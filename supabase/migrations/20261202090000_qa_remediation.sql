BEGIN;

-- ============================================================
-- F-ADM-11  Maker-checker: super-admin grants need a second approver
-- ============================================================
CREATE TABLE IF NOT EXISTS public.admin_role_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by uuid NOT NULL REFERENCES public.platform_users(id) ON DELETE CASCADE,
  target_id uuid NOT NULL REFERENCES public.platform_users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('super_admin')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by uuid REFERENCES public.platform_users(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS admin_role_requests_one_pending ON public.admin_role_requests(target_id) WHERE status = 'pending';
ALTER TABLE public.admin_role_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_role_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.admin_role_requests TO service_role;

-- ============================================================
-- F-GRP-11  Advisor conflict-of-interest disclosure on each signal
-- ============================================================
ALTER TABLE public.advisor_signals ADD COLUMN IF NOT EXISTS conflict_disclosure text NOT NULL DEFAULT '';

-- ============================================================
-- NEW-8  Saved startups stored per investor on the server
-- ============================================================
CREATE TABLE IF NOT EXISTS public.saved_startups (
  user_id uuid NOT NULL REFERENCES public.platform_users(id) ON DELETE CASCADE,
  startup_id uuid NOT NULL REFERENCES public.platform_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, startup_id)
);
ALTER TABLE public.saved_startups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.saved_startups FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.saved_startups TO service_role;

-- ============================================================
-- F-PAY-05 / 06 / 07  Subscription periods, refunds/disputes, CAD and tax
-- ============================================================
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS period_start timestamptz,
  ADD COLUMN IF NOT EXISTS period_end timestamptz,
  ADD COLUMN IF NOT EXISTS subtotal numeric(10,2),
  ADD COLUMN IF NOT EXISTS tax_amount numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_rate numeric(7,5),
  ADD COLUMN IF NOT EXISTS tax_label text,
  ADD COLUMN IF NOT EXISTS tax_province text,
  ADD COLUMN IF NOT EXISTS refunded_amount numeric(10,2),
  ADD COLUMN IF NOT EXISTS refunded_at timestamptz;
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE public.payments ADD CONSTRAINT payments_status_check
  CHECK (status IN ('pending','completed','failed','refunded','disputed'));
CREATE INDEX IF NOT EXISTS payments_user_item ON public.payments(user_id, item_type, item_id);

-- Same function as before, but a confirmed payment may now be in USD or CAD.
CREATE OR REPLACE FUNCTION public.record_confirmed_checkout(
  payer_id uuid, purchase_type text, purchase_id text, paid_amount numeric,
  paid_currency text, provider_reference text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE saved public.payments; affected integer;
BEGIN
  IF purchase_type IS NULL OR purchase_type NOT IN ('training','group_join','group_monthly')
    OR paid_amount IS NULL OR paid_amount <= 0 OR upper(paid_currency) NOT IN ('USD','CAD')
    OR length(coalesce(provider_reference,''))=0 THEN RAISE EXCEPTION 'Invalid confirmed payment'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('checkout:'||provider_reference,0));
  SELECT * INTO saved FROM public.payments WHERE transaction_ref=provider_reference ORDER BY created_at LIMIT 1;
  IF saved.id IS NOT NULL THEN
    IF saved.user_id<>payer_id OR saved.item_type<>purchase_type OR saved.item_id<>purchase_id OR saved.amount<>paid_amount OR upper(saved.currency)<>upper(paid_currency) THEN RAISE EXCEPTION 'Payment reference belongs to another purchase'; END IF;
    RETURN jsonb_build_object('payment',to_jsonb(saved),'created',false);
  END IF;
  IF purchase_type='training' THEN
    PERFORM 1 FROM public.trainings WHERE id=purchase_id::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Purchased training no longer exists'; END IF;
    INSERT INTO public.training_enrollments(training_id,user_id) VALUES(purchase_id::uuid,payer_id) ON CONFLICT(training_id,user_id) DO NOTHING;
    GET DIAGNOSTICS affected=ROW_COUNT;
    IF affected>0 THEN UPDATE public.trainings SET enrolled=enrolled+1 WHERE id=purchase_id::uuid; END IF;
  ELSE
    PERFORM 1 FROM public.advisor_groups WHERE id=purchase_id::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Purchased group no longer exists'; END IF;
    INSERT INTO public.advisor_group_members(group_id,user_id) VALUES(purchase_id::uuid,payer_id) ON CONFLICT(group_id,user_id) DO NOTHING;
    GET DIAGNOSTICS affected=ROW_COUNT;
    IF affected>0 THEN UPDATE public.advisor_groups SET member_count=member_count+1 WHERE id=purchase_id::uuid; END IF;
  END IF;
  INSERT INTO public.payments(user_id,item_type,item_id,amount,currency,status,payment_method,transaction_ref)
    VALUES(payer_id,purchase_type,purchase_id,paid_amount,upper(paid_currency),'completed','card',provider_reference) RETURNING * INTO saved;
  RETURN jsonb_build_object('payment',to_jsonb(saved),'created',true);
END $$;
REVOKE ALL ON FUNCTION public.record_confirmed_checkout(uuid,text,text,numeric,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_confirmed_checkout(uuid,text,text,numeric,text,text) TO service_role;

-- ============================================================
-- F-PAY-10  Advisor earnings ledger and payouts
-- ============================================================
CREATE TABLE IF NOT EXISTS public.advisor_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advisor_id uuid NOT NULL REFERENCES public.platform_users(id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency IN ('USD','CAD')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled')),
  reference text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
CREATE INDEX IF NOT EXISTS advisor_payouts_advisor ON public.advisor_payouts(advisor_id, created_at DESC);

-- Append-only: entries are never updated or deleted; corrections are new entries.
CREATE TABLE IF NOT EXISTS public.advisor_ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advisor_id uuid NOT NULL REFERENCES public.platform_users(id),
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  entry_type text NOT NULL CHECK (entry_type IN ('sale','refund','dispute_hold','dispute_release','payout','adjustment')),
  amount numeric(12,2) NOT NULL,
  currency text NOT NULL CHECK (currency IN ('USD','CAD')),
  note text NOT NULL DEFAULT '',
  payout_id uuid REFERENCES public.advisor_payouts(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS advisor_ledger_once ON public.advisor_ledger_entries(payment_id, entry_type)
  WHERE payment_id IS NOT NULL AND entry_type IN ('sale','dispute_hold','dispute_release');
CREATE INDEX IF NOT EXISTS advisor_ledger_advisor ON public.advisor_ledger_entries(advisor_id, created_at DESC);

ALTER TABLE public.advisor_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advisor_ledger_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.advisor_payouts, public.advisor_ledger_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.advisor_payouts TO service_role;
GRANT SELECT, INSERT ON public.advisor_ledger_entries TO service_role;

-- A payout and its ledger entry commit together, serialised per advisor so two
-- payouts can never spend the same balance.
CREATE OR REPLACE FUNCTION public.create_advisor_payout(
  p_advisor uuid, p_creator uuid, p_amount numeric, p_currency text, p_minimum numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE bal numeric; amt numeric; saved public.advisor_payouts;
BEGIN
  IF upper(p_currency) NOT IN ('USD','CAD') THEN RAISE EXCEPTION 'Unsupported currency'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('payout:'||p_advisor::text,0));
  SELECT coalesce(sum(amount),0) INTO bal FROM public.advisor_ledger_entries WHERE advisor_id=p_advisor AND currency=upper(p_currency);
  amt := round(coalesce(p_amount, bal), 2);
  IF amt IS NULL OR amt <= 0 THEN RAISE EXCEPTION 'There is nothing to pay out'; END IF;
  IF amt > bal THEN RAISE EXCEPTION 'The payout is more than the available balance'; END IF;
  IF amt < coalesce(p_minimum,0) THEN RAISE EXCEPTION 'The payout is below the minimum'; END IF;
  INSERT INTO public.advisor_payouts(advisor_id,amount,currency,created_by) VALUES (p_advisor,amt,upper(p_currency),p_creator) RETURNING * INTO saved;
  INSERT INTO public.advisor_ledger_entries(advisor_id,entry_type,amount,currency,note,payout_id)
    VALUES (p_advisor,'payout',-amt,upper(p_currency),'Payout requested',saved.id);
  RETURN jsonb_build_object('payout',to_jsonb(saved),'balance',bal-amt);
END $$;

CREATE OR REPLACE FUNCTION public.set_advisor_payout_status(
  p_payout uuid, p_status text, p_reference text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE p public.advisor_payouts;
BEGIN
  IF p_status NOT IN ('paid','cancelled') THEN RAISE EXCEPTION 'Status must be paid or cancelled'; END IF;
  SELECT * INTO p FROM public.advisor_payouts WHERE id=p_payout FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payout not found'; END IF;
  IF p.status <> 'pending' THEN RAISE EXCEPTION 'This payout has already been settled'; END IF;
  UPDATE public.advisor_payouts SET status=p_status, reference=coalesce(p_reference,''),
    paid_at=CASE WHEN p_status='paid' THEN now() ELSE NULL END WHERE id=p_payout RETURNING * INTO p;
  IF p_status='cancelled' THEN
    INSERT INTO public.advisor_ledger_entries(advisor_id,entry_type,amount,currency,note,payout_id)
      VALUES (p.advisor_id,'adjustment',p.amount,p.currency,'Payout cancelled',p.id);
  END IF;
  RETURN to_jsonb(p);
END $$;
REVOKE ALL ON FUNCTION public.create_advisor_payout(uuid,uuid,numeric,text,numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_advisor_payout_status(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_advisor_payout(uuid,uuid,numeric,text,numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_advisor_payout_status(uuid,text,text) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
