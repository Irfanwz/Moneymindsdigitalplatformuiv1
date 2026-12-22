import cron from "node-cron";
import { queueAgent } from "../services/agentService.js";

// A restart or deploy must not start another full recalculation when one ran recently: on 22 Dec
// every restart queued one, so it ran 7 times in a day (NEW-06). The daily schedule always runs.
const STARTUP_SKIP_MS = 20 * 60 * 60 * 1000;

export async function ranRecently(store, now = Date.now()) {
  if (typeof store.listAgentRuns !== "function") return false;
  const runs = await store.listAgentRuns({ agentKey: "credibility", limit: 5 });
  return runs.some((r) => r.agentKey === "credibility" && r.status !== "failed" && now - Date.parse(r.createdAt) < STARTUP_SKIP_MS);
}

export function startCredibilityCron(store) {
  const run=async({atStartup=false}={})=>{
    try {
      if (atStartup && await ranRecently(store)) return;
      const users=await store.listUsers({includeAdmins:true});
      const admin=users.find(u=>u.isAdmin);
      if(admin) await queueAgent(store,{userId:admin.id,agentKey:"credibility",targetId:"all"});
    } catch(error) {console.error("[Agent schedule]",error.message);}
  };
  void run({atStartup:true});
  return cron.schedule("30 9 * * *",()=>run(),{timezone:process.env.AGENT_TIMEZONE || "Asia/Karachi"});
}
