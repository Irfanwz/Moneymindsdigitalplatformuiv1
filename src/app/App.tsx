import { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate, useParams } from "react-router-dom";
const LandingPage = lazy(() => import("@/app/components/LandingPage").then((m) => ({ default: m.LandingPage })));
const LoginPage = lazy(() => import("@/app/components/LoginPage").then((m) => ({ default: m.LoginPage })));
const ProfileApplicationPage = lazy(() => import("@/app/components/ProfileApplicationPage").then((m) => ({ default: m.ProfileApplicationPage })));
const RoleSelectionPage = lazy(() => import("@/app/components/RoleSelectionPage").then((m) => ({ default: m.RoleSelectionPage })));
const StartupDashboard = lazy(() => import("@/app/components/dashboards/StartupDashboard").then((m) => ({ default: m.StartupDashboard })));
const InvestorDashboard = lazy(() => import("@/app/components/dashboards/InvestorDashboard").then((m) => ({ default: m.InvestorDashboard })));
const AdvisorDashboard = lazy(() => import("@/app/components/dashboards/AdvisorDashboard").then((m) => ({ default: m.AdvisorDashboard })));
const StartupAnalytics = lazy(() => import("@/app/components/dashboards/StartupAnalytics").then((m) => ({ default: m.StartupAnalytics })));
const InvestorAnalytics = lazy(() => import("@/app/components/dashboards/InvestorAnalytics").then((m) => ({ default: m.InvestorAnalytics })));
const AdvisorAnalytics = lazy(() => import("@/app/components/dashboards/AdvisorAnalytics").then((m) => ({ default: m.AdvisorAnalytics })));
const AdvisorEarningsPage = lazy(() => import("@/app/components/advisor/AdvisorEarningsPage").then((m) => ({ default: m.AdvisorEarningsPage })));
const StartupProfile = lazy(() => import("@/app/components/profiles/StartupProfile").then((m) => ({ default: m.StartupProfile })));
const InvestorProfile = lazy(() => import("@/app/components/profiles/InvestorProfile").then((m) => ({ default: m.InvestorProfile })));
const AdvisorProfile = lazy(() => import("@/app/components/profiles/AdvisorProfile").then((m) => ({ default: m.AdvisorProfile })));
const StartupEditProfile = lazy(() => import("@/app/components/profiles/StartupEditProfile").then((m) => ({ default: m.StartupEditProfile })));
const InvestorEditProfile = lazy(() => import("@/app/components/profiles/InvestorEditProfile").then((m) => ({ default: m.InvestorEditProfile })));
const AdvisorEditProfile = lazy(() => import("@/app/components/profiles/AdvisorEditProfile").then((m) => ({ default: m.AdvisorEditProfile })));
const FindAdvisorsPage = lazy(() => import("@/app/components/FindAdvisorsPage").then((m) => ({ default: m.FindAdvisorsPage })));
const AdvisorGroupsPage = lazy(() => import("@/app/components/advisor/AdvisorGroupsPage").then((m) => ({ default: m.AdvisorGroupsPage })));
const CreatePostSignalPage = lazy(() => import("@/app/components/advisor/CreatePostSignalPage").then((m) => ({ default: m.CreatePostSignalPage })));
const AIAgentsPage = lazy(() => import("@/app/components/investor/AIAgentsPage").then((m) => ({ default: m.AIAgentsPage })));
const AgentInsightsPage = lazy(() => import("@/app/components/investor/AgentInsightsPage").then((m) => ({ default: m.AgentInsightsPage })));
const AgentActivityPage = lazy(() => import("@/app/components/agents/AgentActivityPage").then((m) => ({ default: m.AgentActivityPage })));
const AdvisorTrainingsPage = lazy(() => import("@/app/components/advisor/AdvisorTrainingsPage").then((m) => ({ default: m.AdvisorTrainingsPage })));
const SessionsPage = lazy(() => import("@/app/components/shared/SessionsPage").then((m) => ({ default: m.SessionsPage })));
const MessagesPage = lazy(() => import("@/app/components/shared/MessagesPage").then((m) => ({ default: m.MessagesPage })));
const TrainingMarketplace = lazy(() => import("@/app/components/shared/TrainingMarketplace").then((m) => ({ default: m.TrainingMarketplace })));
const TrainingDetailPage = lazy(() => import("@/app/components/shared/TrainingDetailPage").then((m) => ({ default: m.TrainingDetailPage })));
const ForgotPasswordPage = lazy(() => import("@/app/components/ForgotPasswordPage").then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import("@/app/components/ResetPasswordPage").then((m) => ({ default: m.ResetPasswordPage })));
const PublicAdvisorProfile = lazy(() => import("@/app/components/profiles/PublicAdvisorProfile").then((m) => ({ default: m.PublicAdvisorProfile })));
const PublicStartupProfile = lazy(() => import("@/app/components/profiles/PublicStartupProfile").then((m) => ({ default: m.PublicStartupProfile })));
const BrowseGroupsPage = lazy(() => import("@/app/components/shared/BrowseGroupsPage").then((m) => ({ default: m.BrowseGroupsPage })));
const PredictionHistoryPage = lazy(() => import("@/app/components/signals/PredictionHistoryPage").then((m) => ({ default: m.PredictionHistoryPage })));
const VerificationUploadPage = lazy(() => import("@/app/components/verification/VerificationUploadPage").then((m) => ({ default: m.VerificationUploadPage })));
const CredibilityScorePage = lazy(() => import("@/app/components/credibility/CredibilityScorePage").then((m) => ({ default: m.CredibilityScorePage })));
import { DashboardLayout } from "@/app/components/DashboardLayout";
import { AuthProvider, useAuth } from "@/app/contexts/AuthContext";
import { ThemeProvider } from "@/app/contexts/ThemeContext";
import { RequireAdmin, RequireRole, RequireSignedIn } from "@/app/components/auth/RouteGuards";
import { Toaster } from "@/app/components/ui/sonner";
const AdminConsole = lazy(() => import("@/app/components/admin/AdminConsole").then((m) => ({ default: m.AdminConsole })));
const PaymentComplete = lazy(() => import("@/app/components/shared/PaymentComplete").then((m) => ({ default: m.PaymentComplete })));
const NotFoundPage = lazy(() => import("@/app/components/NotFoundPage").then((m) => ({ default: m.NotFoundPage })));
import { RouteMeta } from "@/app/components/RouteMeta";
const PrivacyDataPage = lazy(() => import("@/app/components/account/PrivacyDataPage").then((m) => ({ default: m.PrivacyDataPage })));
const BlogIndexPage = lazy(() => import("@/app/components/blog/BlogIndexPage").then((m) => ({ default: m.BlogIndexPage })));
const BlogDetailPage = lazy(() => import("@/app/components/blog/BlogDetailPage").then((m) => ({ default: m.BlogDetailPage })));
const PrivacyPolicyPage = lazy(() => import("@/app/components/legal/PrivacyPolicyPage").then((m) => ({ default: m.PrivacyPolicyPage })));
const TermsOfAdvisoryPage = lazy(() => import("@/app/components/legal/TermsOfAdvisoryPage").then((m) => ({ default: m.TermsOfAdvisoryPage })));
const SecurityDisclosuresPage = lazy(() => import("@/app/components/legal/SecurityDisclosuresPage").then((m) => ({ default: m.SecurityDisclosuresPage })));

function GroupPredictionsRoute() {
  const { groupId } = useParams<{ groupId: string }>();
  const { user } = useAuth();
  return (
    <DashboardLayout userRole="advisor" userName={user?.fullName ?? ""}>
      <div className="p-6 max-w-3xl mx-auto">
        <PredictionHistoryPage groupId={groupId!} />
      </div>
    </DashboardLayout>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Toaster position="top-right" richColors />
        <BrowserRouter>
          <RouteMeta />
          <Suspense fallback={<div role="status" aria-live="polite" className="min-h-screen grid place-items-center text-sm text-slate-500">Loading…</div>}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/advisors" element={<FindAdvisorsPage />} />
            <Route path="/apply" element={<ProfileApplicationPage />} />
            <Route path="/blogs" element={<BlogIndexPage />} />
            <Route path="/blogs/:id" element={<BlogDetailPage />} />
            <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
            <Route path="/privacy" element={<PrivacyPolicyPage />} />
            <Route path="/terms-of-advisory" element={<TermsOfAdvisoryPage />} />
            <Route path="/terms" element={<TermsOfAdvisoryPage />} />
            <Route path="/security-disclosures" element={<SecurityDisclosuresPage />} />
            <Route path="/security" element={<SecurityDisclosuresPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />

            <Route element={<RequireSignedIn />}>
              <Route path="/choose-role" element={<RoleSelectionPage />} />
              <Route path="/payments/complete" element={<PaymentComplete/>}/>
              <Route path="/account/privacy" element={<PrivacyDataPage />} />
            </Route>

            <Route element={<RequireRole role="startup" />}>
              <Route path="/startup/dashboard" element={<StartupDashboard />} />
              <Route path="/startup/analytics" element={<StartupAnalytics />} />
              <Route path="/startup/profile" element={<StartupProfile />} />
              <Route path="/startup/edit-profile" element={<StartupEditProfile />} />
              <Route path="/startup/trainings" element={<TrainingMarketplace userRole="startup" />} />
              <Route path="/startup/trainings/:id" element={<TrainingDetailPage userRole="startup" />} />
              <Route path="/startup/find-advisors" element={<FindAdvisorsPage userRole="startup" />} />
              <Route path="/startup/groups" element={<BrowseGroupsPage userRole="startup" />} />
            </Route>

            <Route element={<RequireRole role="investor" />}>
              <Route path="/investor/dashboard" element={<InvestorDashboard />} />
              <Route path="/investor/analytics" element={<InvestorAnalytics />} />
              <Route path="/investor/profile" element={<InvestorProfile />} />
              <Route path="/investor/edit-profile" element={<InvestorEditProfile />} />
              <Route path="/investor/ai-agents" element={<AIAgentsPage />} />
              <Route path="/investor/ai-agents/:agentId/insights" element={<AgentInsightsPage />} />
              <Route path="/investor/trainings" element={<TrainingMarketplace userRole="investor" />} />
              <Route path="/investor/trainings/:id" element={<TrainingDetailPage userRole="investor" />} />
              <Route path="/investor/find-advisors" element={<FindAdvisorsPage userRole="investor" />} />
              <Route path="/investor/groups" element={<BrowseGroupsPage userRole="investor" />} />
            </Route>

            <Route element={<RequireRole role="advisor" />}>
              <Route path="/advisor/dashboard" element={<AdvisorDashboard />} />
              <Route path="/advisor/analytics" element={<AdvisorAnalytics />} />
              <Route path="/advisor/earnings" element={<AdvisorEarningsPage />} />
              <Route path="/advisor/profile" element={<AdvisorProfile />} />
              <Route path="/advisor/edit-profile" element={<AdvisorEditProfile />} />
              <Route path="/advisor/sessions" element={<Navigate to="/sessions" replace />} />
              <Route path="/advisor/groups" element={<AdvisorGroupsPage />} />
              <Route path="/advisor/groups/:groupId/create-signal" element={<CreatePostSignalPage />} />
              <Route path="/advisor/groups/:groupId/predictions" element={<GroupPredictionsRoute />} />
              <Route path="/advisor/trainings" element={<AdvisorTrainingsPage />} />
              <Route path="/advisor/trainings/:id" element={<TrainingDetailPage userRole="advisor" />} />
              <Route path="/advisor/credibility" element={<CredibilityScorePage />} />
            </Route>

            {/* Verification — available to all signed-in users */}
            <Route element={<RequireSignedIn />}>
              <Route path="/verify" element={<VerificationUploadPage />} />
              <Route path="/activity" element={<AgentActivityPage />} />
              <Route path="/messages" element={<MessagesPage />} />
              <Route path="/sessions" element={<SessionsPage />} />
            </Route>

            {/* Public profile routes (any signed-in user) */}
            <Route element={<RequireSignedIn />}>
              <Route path="/advisors/:userId/profile" element={<PublicAdvisorProfile />} />
              <Route path="/startups/:userId/profile" element={<PublicStartupProfile />} />
            </Route>

            <Route element={<RequireAdmin />}>
              {['dashboard','users','ecosystem','reviews','agents','agents/verification','agents/due-diligence','agents/documents','agents/signals','agents/predictions','agents/research','content','payments','reports','settings','ai-config','token-report','profile'].map(section=><Route key={section} path={`/admin/${section}`} element={<AdminConsole section={section}/>} />)}
              <Route path="/admin" element={<Navigate to="/admin/dashboard" replace/>}/>
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
