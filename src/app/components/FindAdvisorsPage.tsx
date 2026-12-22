import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Header } from "@/app/components/Header";
import { InstitutionalFooter } from "@/app/components/footer/InstitutionalFooter";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Badge } from "@/app/components/ui/badge";
import { 
  getAdvisorAvatar, 
  getInitials, 
  getAvatarGradient, 
  getAdvisorLocationDetails,
  isRealImage 
} from "@/app/lib/avatarHelper";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/app/components/ui/select";
import {
  Search,
  Filter,
  Award,
  Briefcase,
  MapPin,
  CheckCircle2,
  Heart,
  ArrowRight,
  MessageSquare,
  Loader2,
  Lock,
  X,
  Sparkles,
  LayoutGrid,
  List,
} from "lucide-react";
import { useAuth } from "@/app/contexts/AuthContext";
import { searchAdvisors, sendConnectionRequest } from "@/app/lib/api";
import type { AdvisorSearchResult } from "@/app/types/search";

const SPECIALIZATION_LABELS: Record<string, string> = {
  "financial-planning": "Financial Planning",
  fundraising: "Fundraising Strategy",
  "cfo-services": "CFO Services",
  "cap-table": "Cap Table Management",
  "m-and-a": "M&A Advisory",
  "tax-strategy": "Tax Strategy",
  "growth-strategy": "Growth Strategy",
};

/**
 * AdvisorCard: Exact visual style matching Landing Page Image 2
 * Compact proportions, initials avatar fallback, floating tags, and TripMates member stack
 */
function AdvisorCard({
  advisor,
  user,
  onViewProfile,
}: {
  advisor: any;
  user: any;
  onViewProfile: (userId: string) => void;
}) {
  const loc = getAdvisorLocationDetails(advisor.location);
  const specLabel = SPECIALIZATION_LABELS[advisor.specialization] ?? advisor.specialization ?? advisor.title;
  const avatarPhoto = getAdvisorAvatar(advisor);
  const totalMembers = advisor.membersCount || 0;
  const members = advisor.members || [];

  return (
    <div className="rounded-2xl overflow-hidden bg-white dark:bg-[#0c1424] border border-slate-200/90 dark:border-slate-800 shadow-md hover:shadow-xl hover:-translate-y-1 transition-all duration-300 flex flex-col justify-between group">
      
      {/* Top Header Area: Real Photo if provided, otherwise sleek initials avatar */}
      <div className="relative h-44 sm:h-48 w-full overflow-hidden bg-gradient-to-br from-[#0c1527] via-[#09101f] to-[#060b14] flex items-center justify-center">
        {avatarPhoto ? (
          <img
            src={avatarPhoto}
            alt={advisor.name}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center relative overflow-hidden">
            {/* Subtle ambient fintech glow */}
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(6,182,212,0.14),transparent_70%)]" />
            <div className="absolute inset-0 opacity-10 bg-[linear-gradient(to_right,#ffffff0a_1px,transparent_1px),linear-gradient(to_bottom,#ffffff0a_1px,transparent_1px)] bg-[size:14px_14px]" />
            
            {/* Centered Initials Avatar Badge */}
            <div className={`relative w-20 h-20 rounded-2xl bg-gradient-to-tr ${getAvatarGradient(advisor.name)} flex items-center justify-center shadow-lg ring-2 ring-white/15 group-hover:scale-105 group-hover:ring-emerald-500/50 transition-all duration-300`}>
              <span className="font-extrabold text-white text-2xl tracking-wider select-none drop-shadow-md">
                {getInitials(advisor.name)}
              </span>
              {advisor.isVerified === true && (
              <div className="absolute -bottom-1 -right-1 h-5 w-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-md border-2 border-[#0c1527]">
                <CheckCircle2 className="h-3 w-3 stroke-[3]" />
              </div>
              )}
            </div>
          </div>
        )}

        {/* Floating Heart Button */}
        <button 
          onClick={(e) => { e.stopPropagation(); }}
          className="absolute top-3 left-3 h-8 w-8 rounded-full bg-white/85 dark:bg-slate-900/80 backdrop-blur-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:text-rose-500 hover:scale-110 transition-all shadow-sm cursor-pointer z-10"
          title="Favorite Advisor"
        >
          <Heart className="h-3.5 w-3.5" />
        </button>

        {/* Floating Experience Badge */}
        <span className="absolute top-3 right-3 text-[10px] font-mono font-bold text-emerald-300 bg-slate-950/85 border border-emerald-500/40 px-2.5 py-0.5 rounded-full backdrop-blur-md shadow-sm z-10">
          {advisor.yearsExperience ? `${advisor.yearsExperience}+ Years` : (advisor.experience || "10+ Years")}
        </span>
      </div>

      {/* Card Body */}
      <div className="p-4 sm:p-4.5 flex flex-col justify-between flex-1">
        <div>
          {/* Advisor Name */}
          <h3 className="font-bold text-slate-900 dark:text-white text-base sm:text-lg tracking-tight group-hover:text-emerald-500 transition-colors line-clamp-1">
            {advisor.name}
          </h3>

          {/* Flag + Origin Country */}
          <div className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 font-semibold mt-1">
            <span className="text-sm leading-none">{loc.flag}</span>
            <span>From {loc.from}</span>
          </div>

          {/* City / Based in */}
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono line-clamp-1">
            Based in {loc.based}
          </p>

          {/* Verified Status Tag: only for admin-verified profiles (LIVE-10) */}
          {advisor.isVerified === true ? (
            <div className="flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 flex-shrink-0" />
              <span>Verified Financial Advisor</span>
            </div>
          ) : (
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              Financial Advisor
            </div>
          )}

          {/* Role & Specialization */}
          <p className="text-[10px] font-mono text-cyan-600 dark:text-cyan-400 tracking-wide uppercase mt-1 line-clamp-1 font-medium">
            {advisor.title || specLabel}
          </p>

          {/* Advisory Members Stack (TripMates pattern) */}
          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 tracking-tight">
                Your Advisory Members so far ({totalMembers})
              </span>
            </div>

            <div 
              className="flex items-center justify-between rounded-lg py-0.5 px-0.5"
              title={!user ? "Sign in to reveal verified member identities" : "Verified Advisory Members"}
            >
              <div className="flex items-center -space-x-2 overflow-hidden py-0.5">
                {members.slice(0, 5).map((member: any, mIdx: number) => {
                  const hasReal = isRealImage(member.avatarUrl);
                  return (
                    <div
                      key={member.id || mIdx}
                      className={`h-7 w-7 sm:h-8 sm:w-8 rounded-full border-2 border-white dark:border-[#0c1424] flex items-center justify-center transition-all duration-300 relative ${
                        hasReal ? "overflow-hidden" : `bg-gradient-to-tr ${getAvatarGradient(member.name)}`
                      } ${
                        !user
                           ? "filter blur-[3.5px] opacity-75 select-none pointer-events-none"
                          : "shadow-sm hover:scale-110 hover:z-20 cursor-pointer"
                      }`}
                      title={user ? `${member.name} (${member.company || member.role})` : "Verified Member"}
                    >
                      {hasReal ? (
                        <img src={member.avatarUrl} alt={member.name} className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-[10px] sm:text-[11px] font-extrabold text-white select-none">
                          {getInitials(member.name)}
                        </span>
                      )}
                    </div>
                  );
                })}
                {totalMembers > 5 && (
                  <span className="h-7 w-7 sm:h-8 sm:w-8 rounded-full bg-slate-100 dark:bg-slate-800/90 border-2 border-white dark:border-[#0c1424] text-[9px] font-bold text-slate-600 dark:text-slate-300 flex items-center justify-center">
                    +{totalMembers - 5}
                  </span>
                )}
              </div>

              {!user && (
                <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5 ml-1">
                  <span>Reveal</span>
                  <ArrowRight className="h-2.5 w-2.5" />
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions: Exact clean full-width button matching Landing Page */}
        <div className="pt-3.5">
          <Button
            onClick={() => onViewProfile(advisor.userId || advisor.id)}
            className="w-full bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-semibold text-xs rounded-none py-2 flex items-center justify-center gap-1.5 transition-all shadow-sm group-hover:bg-emerald-600 dark:group-hover:bg-emerald-600 cursor-pointer"
          >
            <span>View Profile</span>
            <ArrowRight className="h-3 w-3" />
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * AdvisorListItem: Clean, high-density horizontal row layout for List View
 */
function AdvisorListItem({
  advisor,
  user,
  onViewProfile,
}: {
  advisor: any;
  user: any;
  onViewProfile: (userId: string) => void;
}) {
  const loc = getAdvisorLocationDetails(advisor.location);
  const specLabel = SPECIALIZATION_LABELS[advisor.specialization] ?? advisor.specialization ?? advisor.title;
  const avatarPhoto = getAdvisorAvatar(advisor);
  const totalMembers = advisor.membersCount || 0;
  const members = advisor.members || [];

  return (
    <div className="rounded-2xl bg-white dark:bg-[#0c1424] border border-slate-200/90 dark:border-slate-800 hover:border-cyan-500/40 shadow-sm hover:shadow-xl transition-all duration-300 p-4 sm:p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-5 group">
      
      {/* Left: Avatar + Details */}
      <div className="flex items-center gap-4 flex-1 min-w-0">
        <div className="relative flex-shrink-0">
          {avatarPhoto ? (
            <img
              src={avatarPhoto}
              alt={advisor.name}
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover ring-2 ring-emerald-500/30"
            />
          ) : (
            <div className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr ${getAvatarGradient(advisor.name)} flex items-center justify-center shadow-md ring-2 ring-emerald-500/30`}>
              <span className="font-extrabold text-white text-lg sm:text-xl tracking-wider select-none">
                {getInitials(advisor.name)}
              </span>
            </div>
          )}
          {advisor.isVerified === true && (
          <div className="absolute -bottom-1 -right-1 h-5 w-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-sm border-2 border-[#0c1424]">
            <CheckCircle2 className="h-3 w-3 stroke-[3]" />
          </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
              {advisor.name}
            </h3>
            <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded-full">
              {advisor.yearsExperience || 8}+ Years Exp
            </span>
            <span className="text-[10px] font-mono text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 border border-cyan-500/25 px-2 py-0.5 rounded-full">
              {advisor.typicalRate || "$300/hr"}
            </span>
          </div>

          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 truncate">
            {advisor.title || specLabel}
          </p>

          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex-wrap">
            <span className="flex items-center gap-1 font-medium">
              <span>{loc.flag}</span>
              <span>From {loc.from}</span>
            </span>
            <span>•</span>
            <span className="truncate">Based in {loc.based}</span>
            <span>•</span>
            {advisor.isVerified === true
              ? <span className="text-emerald-500 dark:text-emerald-400 font-medium">✓ Verified Financial Advisor</span>
              : <span className="font-medium">Financial Advisor</span>}
          </div>
        </div>
      </div>

      {/* Center: Advisory Members Stack */}
      <div className="flex flex-col items-start md:items-end justify-center pr-2">
        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5">
          Advisory Members ({totalMembers})
        </span>
        <div className="flex items-center -space-x-2 overflow-hidden py-0.5">
          {members.slice(0, 4).map((member: any, mIdx: number) => {
            const hasReal = isRealImage(member.avatarUrl);
            return (
              <div
                key={member.id || mIdx}
                className={`h-7 w-7 rounded-full border-2 border-white dark:border-[#0c1424] flex items-center justify-center ${
                  hasReal ? "overflow-hidden" : `bg-gradient-to-tr ${getAvatarGradient(member.name)}`
                } ${!user ? "filter blur-[3px] opacity-75 select-none" : "shadow-sm"}`}
                title={user ? member.name : "Verified Member"}
              >
                {hasReal ? (
                  <img src={member.avatarUrl} alt={member.name} className="w-full h-full object-cover" />
                ) : (
                  <span className="text-[9px] font-extrabold text-white select-none">
                    {getInitials(member.name)}
                  </span>
                )}
              </div>
            );
          })}
          {totalMembers > 4 && (
            <span className="h-7 w-7 rounded-full bg-slate-100 dark:bg-slate-800 border-2 border-white dark:border-[#0c1424] text-[9px] font-bold text-slate-400 flex items-center justify-center">
              +{totalMembers - 4}
            </span>
          )}
        </div>
      </div>

      {/* Right: Actions */}
      <div className="flex items-center gap-3 w-full md:w-auto justify-end pt-3 md:pt-0 border-t md:border-t-0 border-slate-100 dark:border-slate-800">
        <Button
          onClick={() => onViewProfile(advisor.userId || advisor.id)}
          className="w-full md:w-auto bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-emerald-600 text-white font-semibold text-xs rounded-none px-5 py-2.5 flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
        >
          <span>View Profile</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

interface FindAdvisorsPageProps {
  userRole?: "startup" | "investor";
  userName?: string;
}

export function FindAdvisorsPage({ userRole }: FindAdvisorsPageProps) {
  const { session, user } = useAuth();
  const navigate = useNavigate();
  const [advisors, setAdvisors] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIndustry, setSelectedIndustry] = useState("all");
  const [selectedSpecialization, setSelectedSpecialization] = useState("all");
  const [sortBy, setSortBy] = useState("credibility");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const userName = user?.fullName ?? "";

  const loadAdvisors = async (params?: { industry?: string; specialization?: string; q?: string }) => {
    setIsLoading(true);
    try {
      let list: any[] = [];
      if (session?.user) {
        try {
          const res = await searchAdvisors((session?.token ?? ""), params);
          if (res?.advisors && res.advisors.length > 0) {
            list = res.advisors;
          }
        } catch {}
      }
      if (list.length === 0) {
        try {
          const publicRes = await fetch("/api/public/advisors").then((r) => r.ok ? r.json() : null);
          if (publicRes?.advisors && publicRes.advisors.length > 0) {
            list = publicRes.advisors;
          }
        } catch {}
      }
      // Only real advisors are shown; an empty directory is shown as empty, never padded with samples.
      setAdvisors(list);
    } catch {
      setAdvisors([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAdvisors();
  }, [session?.user?.id, session?.token]);

  const handleSearch = () => {
    loadAdvisors({
      industry: selectedIndustry !== "all" ? selectedIndustry : undefined,
      specialization: selectedSpecialization !== "all" ? selectedSpecialization : undefined,
      q: searchQuery || undefined,
    });
  };

  // Instant real-time search & filter across all loaded advisors
  const filteredAndSortedAdvisors = useMemo(() => {
    let result = [...advisors];

    // Filter by query (instant on typing)
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((adv) => {
        const haystack = [
          adv.name,
          adv.title,
          adv.location,
          adv.bio,
          adv.specialization,
          ...(adv.industries || []),
          ...(adv.expertiseAreas || []).map((e: any) => e.area || ""),
        ].join(" ").toLowerCase();
        return haystack.includes(q);
      });
    }

    // Filter by industry
    if (selectedIndustry !== "all") {
      result = result.filter((adv) => 
        adv.industries?.some((ind: string) => ind.toLowerCase() === selectedIndustry.toLowerCase())
      );
    }

    // Filter by specialization
    if (selectedSpecialization !== "all") {
      result = result.filter((adv) => 
        adv.specialization?.toLowerCase() === selectedSpecialization.toLowerCase() ||
        adv.expertiseAreas?.some((e: any) => e.area?.toLowerCase().includes(selectedSpecialization.toLowerCase()))
      );
    }

    // Sort
    result.sort((a, b) => {
      if (sortBy === "experience") return (b.yearsExperience ?? 0) - (a.yearsExperience ?? 0);
      if (sortBy === "clients") return (b.clientsHelped ?? 0) - (a.clientsHelped ?? 0);
      // default: highest credibility
      return (b.credibilityScore ?? 0) - (a.credibilityScore ?? 0);
    });

    return result;
  }, [advisors, searchQuery, selectedIndustry, selectedSpecialization, sortBy]);

  const hasActiveFilters = searchQuery || selectedIndustry !== "all" || selectedSpecialization !== "all" || sortBy !== "credibility";

  return (
    <div className="min-h-screen bg-[#f8fafc] dark:bg-[#090d16] text-slate-900 dark:text-slate-100">
      <Header userRole={userRole} userName={userName} />

      <div className="w-full px-4 py-6 sm:px-8 sm:py-8 xl:px-14">
        
        {/* Page Title & Breadcrumb */}
        <div className="mb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-1.5">
              <Award className="h-4 w-4" />
              <span>Audited Minds Directory</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Find Financial Advisors
            </h1>
            <p className="text-slate-600 dark:text-slate-400 text-sm mt-1 max-w-2xl">
              Explore audited financial advisors, venture CFOs, and risk quants. Review verified track records and connect directly.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-mono text-emerald-700 dark:text-emerald-400 font-semibold">{filteredAndSortedAdvisors.length} Verified Minds</span>
          </div>
        </div>

        {/* Modern Unified Search & Filter Hub */}
        <div className="p-4 sm:p-5 mb-8 rounded-2xl bg-white dark:bg-[#080e1c]/95 border border-slate-200/90 dark:border-slate-800/90 shadow-sm dark:shadow-2xl backdrop-blur-xl">
          <div className="flex flex-col gap-4">
            
            {/* Top Search Input Row */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                <Input
                  placeholder="Search advisors by name, specialization, keywords, or location..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") handleSearch(); }}
                  className="pl-10 pr-9 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/90 border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus-visible:ring-1 focus-visible:ring-cyan-500 dark:focus-visible:ring-cyan-400 focus-visible:border-cyan-500 dark:focus-visible:border-cyan-400/80 transition-all"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2">
                <Button 
                  onClick={handleSearch}
                  className="bg-gradient-to-r from-cyan-600 via-teal-500 to-emerald-500 dark:from-cyan-500 dark:via-teal-400 dark:to-emerald-400 hover:from-cyan-500 hover:to-emerald-400 text-white dark:text-slate-950 font-bold text-xs rounded-none px-5 py-2.5 flex items-center gap-2 shadow-sm dark: transition-all cursor-pointer"
                >
                  <Filter className="h-3.5 w-3.5" />
                  <span>Search</span>
                </Button>

                {hasActiveFilters && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSearchQuery("");
                      setSelectedIndustry("all");
                      setSelectedSpecialization("all");
                      setSortBy("credibility");
                    }}
                    className="text-xs text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/20 rounded-xl px-3 cursor-pointer"
                  >
                    Reset
                  </Button>
                )}
              </div>
            </div>

            {/* Dropdown Filters Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800/60">
              {/* Industry Select */}
              <div>
                <label className="text-[11px] font-mono font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 block">
                  Industry Focus
                </label>
                <Select value={selectedIndustry} onValueChange={setSelectedIndustry}>
                  <SelectTrigger className="bg-slate-50 dark:bg-slate-900/90 border-slate-200 dark:border-slate-800 rounded-xl text-xs h-9 text-slate-800 dark:text-slate-200 focus:ring-cyan-500/40">
                    <SelectValue placeholder="All Industries" />
                  </SelectTrigger>
                  <SelectContent className="bg-white dark:bg-[#0b1324] border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                    <SelectItem value="all">All Industries</SelectItem>
                    <SelectItem value="FinTech">FinTech</SelectItem>
                    <SelectItem value="HealthTech">HealthTech</SelectItem>
                    <SelectItem value="CleanTech">CleanTech</SelectItem>
                    <SelectItem value="EdTech">EdTech</SelectItem>
                    <SelectItem value="AI/ML">AI / Machine Learning</SelectItem>
                    <SelectItem value="SaaS">B2B SaaS</SelectItem>
                    <SelectItem value="E-Commerce">E-Commerce</SelectItem>
                    <SelectItem value="Blockchain">Blockchain &amp; Web3</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Specialization Select */}
              <div>
                <label className="text-[11px] font-mono font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 block">
                  Advisory Specialization
                </label>
                <Select value={selectedSpecialization} onValueChange={setSelectedSpecialization}>
                  <SelectTrigger className="bg-slate-50 dark:bg-slate-900/90 border-slate-200 dark:border-slate-800 rounded-xl text-xs h-9 text-slate-800 dark:text-slate-200 focus:ring-cyan-500/40">
                    <SelectValue placeholder="All Specializations" />
                  </SelectTrigger>
                  <SelectContent className="bg-white dark:bg-[#0b1324] border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                    <SelectItem value="all">All Specializations</SelectItem>
                    <SelectItem value="financial-planning">Financial Planning</SelectItem>
                    <SelectItem value="fundraising">Fundraising Strategy</SelectItem>
                    <SelectItem value="cfo-services">CFO Services</SelectItem>
                    <SelectItem value="cap-table">Cap Table Management</SelectItem>
                    <SelectItem value="growth-strategy">Growth Strategy</SelectItem>
                    <SelectItem value="m-and-a">M&amp;A Advisory</SelectItem>
                    <SelectItem value="tax-strategy">Tax Strategy</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Sort By Select */}
              <div>
                <label className="text-[11px] font-mono font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 block">
                  Rank &amp; Order
                </label>
                <Select value={sortBy} onValueChange={setSortBy}>
                  <SelectTrigger className="bg-slate-50 dark:bg-slate-900/90 border-slate-200 dark:border-slate-800 rounded-xl text-xs h-9 text-slate-800 dark:text-slate-200 focus:ring-cyan-500/40">
                    <SelectValue placeholder="Sort by" />
                  </SelectTrigger>
                  <SelectContent className="bg-white dark:bg-[#0b1324] border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                    <SelectItem value="credibility">Highest Audited Credibility</SelectItem>
                    <SelectItem value="experience">Most Experienced</SelectItem>
                    <SelectItem value="clients">Most Clients Helped</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Quick Filter Tags Row */}
            <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-slate-100 dark:border-slate-800/40">
              <span className="text-[11px] font-mono text-slate-500">Quick Filters:</span>
              {["FinTech", "AI/ML", "SaaS", "growth-strategy", "cfo-services", "fundraising"].map((tag) => {
                const isSpecialty = tag.includes("-");
                const isActive = isSpecialty ? selectedSpecialization === tag : selectedIndustry === tag;
                return (
                  <button
                    key={tag}
                    onClick={() => {
                      if (isSpecialty) {
                        setSelectedSpecialization(isActive ? "all" : tag);
                      } else {
                        setSelectedIndustry(isActive ? "all" : tag);
                      }
                    }}
                    className={`text-[11px] font-mono font-medium px-2.5 py-0.5 rounded-full border transition-all cursor-pointer ${
                      isActive
                        ? "bg-cyan-50 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border-cyan-400 dark:border-cyan-400/80 shadow-xs"
                        : "bg-slate-50 dark:bg-slate-900/80 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700"
                    }`}
                  >
                    {SPECIALIZATION_LABELS[tag] || tag}
                  </button>
                );
              })}
            </div>

          </div>
        </div>

        {/* Live Status & View Switcher Row */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-2 text-xs font-mono text-slate-600 dark:text-slate-400">
            {isLoading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-600 dark:text-cyan-400" />
                <span>Syncing verified advisor directory…</span>
              </>
            ) : (
              <span>Showing {filteredAndSortedAdvisors.length} Financial Advisors</span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-500/30 px-2.5 py-0.5 rounded-full">
              ✓ Audited Track Records
            </span>

            {/* Segmented View Switcher (Grid View vs List View) */}
            <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 shadow-inner">
              <button
                onClick={() => setViewMode("grid")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-none text-xs font-semibold transition-all cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-gradient-to-r from-cyan-600 to-emerald-600 dark:from-cyan-500 dark:to-emerald-500 text-white dark:text-slate-950 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
                title="Grid View (4-Column Cards)"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Grid</span>
              </button>

              <button
                onClick={() => setViewMode("list")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-none text-xs font-semibold transition-all cursor-pointer ${
                  viewMode === "list"
                    ? "bg-gradient-to-r from-cyan-600 to-emerald-600 dark:from-cyan-500 dark:to-emerald-500 text-white dark:text-slate-950 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
                title="List View (Horizontal Rows)"
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">List</span>
              </button>
            </div>
          </div>
        </div>

        {/* Institutional Skeleton Loading State */}
        {isLoading && (
          viewMode === "grid" ? (
            <div aria-busy="true" aria-label="Loading advisors" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-2xl bg-white dark:bg-[#0c1424] border border-slate-200/90 dark:border-slate-800 p-5 shadow-sm space-y-4 animate-pulse"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="h-12 w-12 rounded-2xl bg-slate-200/80 dark:bg-slate-800 shrink-0" />
                      <div className="space-y-2">
                        <div className="h-4 w-28 rounded-md bg-slate-200/90 dark:bg-slate-800" />
                        <div className="h-3 w-20 rounded-md bg-slate-100 dark:bg-slate-800/70" />
                      </div>
                    </div>
                    <div className="h-6 w-14 rounded-full bg-cyan-100/70 dark:bg-cyan-950/50" />
                  </div>
                  <div className="space-y-2 pt-1">
                    <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
                    <div className="h-3 w-4/5 rounded bg-slate-100 dark:bg-slate-800/70" />
                  </div>
                  <div className="flex gap-2">
                    <div className="h-5 w-16 rounded-full bg-slate-100 dark:bg-slate-800/80" />
                    <div className="h-5 w-20 rounded-full bg-slate-100 dark:bg-slate-800/80" />
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/70">
                    <div className="h-8 rounded-lg bg-slate-100/80 dark:bg-slate-800/50" />
                    <div className="h-8 rounded-lg bg-slate-100/80 dark:bg-slate-800/50" />
                    <div className="h-8 rounded-lg bg-slate-100/80 dark:bg-slate-800/50" />
                  </div>
                  <div className="h-9 w-full rounded-xl bg-slate-200/70 dark:bg-slate-800/80" />
                </div>
              ))}
            </div>
          ) : (
            <div aria-busy="true" aria-label="Loading advisors" className="flex flex-col gap-3.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-2xl bg-white dark:bg-[#0c1424] border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-pulse"
                >
                  <div className="flex items-center gap-4">
                    <div className="h-12 w-12 rounded-2xl bg-slate-200/80 dark:bg-slate-800 shrink-0" />
                    <div className="space-y-2">
                      <div className="h-4 w-40 rounded-md bg-slate-200/90 dark:bg-slate-800" />
                      <div className="h-3 w-56 rounded-md bg-slate-100 dark:bg-slate-800/70" />
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="h-6 w-20 rounded-full bg-slate-100 dark:bg-slate-800/80" />
                    <div className="h-9 w-28 rounded-xl bg-slate-200/80 dark:bg-slate-800" />
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {/* Advisors Display: Either 4-Card Responsive Grid or Clean Horizontal List */}
        {!isLoading && filteredAndSortedAdvisors.length > 0 && (
          viewMode === "grid" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {filteredAndSortedAdvisors.map((advisor) => (
                <AdvisorCard
                  key={advisor.id || advisor.userId}
                  advisor={advisor}
                  user={user}
                  onViewProfile={(userId) => {
                    if (!user) {
                      navigate("/apply");
                    } else {
                      navigate(`/advisors/${userId}/profile`);
                    }
                  }}
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-3.5">
              {filteredAndSortedAdvisors.map((advisor) => (
                <AdvisorListItem
                  key={advisor.id || advisor.userId}
                  advisor={advisor}
                  user={user}
                  onViewProfile={(userId) => {
                    if (!user) {
                      navigate("/apply");
                    } else {
                      navigate(`/advisors/${userId}/profile`);
                    }
                  }}
                />
              ))}
            </div>
          )
        )}

        {/* Empty State */}
        {!isLoading && filteredAndSortedAdvisors.length === 0 && (
          <div className="p-12 text-center rounded-2xl bg-white dark:bg-[#0c1424] border border-slate-200 dark:border-slate-800 shadow-md">
            <Award className="h-12 w-12 mx-auto mb-3 text-slate-400 opacity-60" />
            <h3 className="font-bold text-lg text-slate-900 dark:text-white mb-1">No advisors found</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">
              No financial advisors matched &ldquo;{searchQuery}&rdquo;. Try clearing filters or using different keywords.
            </p>
            <Button
              variant="outline"
              onClick={() => {
                setSearchQuery("");
                setSelectedIndustry("all");
                setSelectedSpecialization("all");
                setSortBy("credibility");
                loadAdvisors();
              }}
              className="rounded-xl border-cyan-500/40 text-cyan-700 dark:text-cyan-400 hover:bg-cyan-50 dark:hover:bg-cyan-950/40"
            >
              Reset All Filters
            </Button>
          </div>
        )}

      </div>
      <InstitutionalFooter />
    </div>
  );
}
