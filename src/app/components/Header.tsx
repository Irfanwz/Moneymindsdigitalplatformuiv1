import { Link, useLocation, useNavigate } from "react-router-dom";
import { Bell, ChevronDown, Menu, Moon, Sun, User, Check, Shield, Lock, ExternalLink, ArrowRight, MessageSquare, Calendar } from "lucide-react";
import { useEffect, useState } from "react";
import logoImg from "@/assets/logo.png";

import { useAuth } from "@/app/contexts/AuthContext";
import { useTheme } from "@/app/contexts/ThemeContext";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import {
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  type Notification,
} from "@/app/lib/api";

interface HeaderProps {
  userRole?: "startup" | "investor" | "advisor" | "admin";
  userName?: string;
  adminShell?: boolean;
  showTicker?: boolean;
}

export function Header({ userRole, userName, adminShell = false, showTicker = false }: HeaderProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const { logout, user, session } = useAuth();
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [headerStats, setHeaderStats] = useState<{ btc?: number; btcChange?: number; eth?: number; ethChange?: number; startups?: number } | null>(null);

  const resolvedUserName = userName ?? user?.fullName ?? "User";
  const resolvedUserRole = user?.isAdmin ? "admin" : user?.currentRole ?? user?.approvedRoles?.[0] ?? userRole;
  const tickerVisible = showTicker || ["startup", "advisor", "investor"].includes(resolvedUserRole ?? "");

  useEffect(() => {
    if (!tickerVisible) return;
    let active = true;
    async function loadStats() {
      try {
        const [marketRes, statsRes] = await Promise.all([
          fetch("/api/public/market").then((r) => r.ok ? r.json() : null).catch(() => null),
          fetch("/api/public/stats").then((r) => r.ok ? r.json() : null).catch(() => null),
        ]);
        if (active) {
          setHeaderStats({
            btc: marketRes?.prices?.btc,
            btcChange: marketRes?.prices?.btcChange,
            eth: marketRes?.prices?.eth,
            ethChange: marketRes?.prices?.ethChange,
            startups: statsRes?.startups,
          });
        }
      } catch {}
    }
    loadStats();
    return () => { active = false; };
  }, [tickerVisible]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    async function load() {
      try {
        const res = await listNotifications(session?.token ?? "");
        if (active) setNotifications(res.notifications);
      } catch {
        // keep defaults
      }
    }
    load();
    const interval = setInterval(load, 30000);
    return () => { active = false; clearInterval(interval); };
  }, [user?.id, session?.token]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleMarkRead = async (id: string) => {
    if (!user) return;
    try {
      await markNotificationRead(session?.token ?? "", id);
      setNotifications((prev) => prev.map((n) => n.id === id ? { ...n, read: true } : n));
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    if (!user) return;
    try {
      await markAllNotificationsRead(session?.token ?? "");
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch {
      // ignore
    }
  };

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  const navLinks = (() => {
    switch (resolvedUserRole) {
      case "startup":
        return [
          { to: "/startup/dashboard", label: "Dashboard" },
          { to: "/startup/profile", label: "Profile" },
          { to: "/activity", label: "Agent Activity" },
          { to: "/startup/groups", label: "Groups" },
          { to: "/startup/trainings", label: "Trainings" },
          { to: "/startup/find-advisors", label: "Find Advisors" },
        ];
      case "investor":
        return [
          { to: "/investor/dashboard", label: "Dashboard" },
          { to: "/investor/profile", label: "Profile" },
          { to: "/activity", label: "Agent Activity" },
          { to: "/investor/groups", label: "Groups" },
          { to: "/investor/ai-agents", label: "AI Agents" },
          { to: "/investor/trainings", label: "Trainings" },
          { to: "/investor/find-advisors", label: "Find Advisors" },
        ];
      case "advisor":
        return [
          { to: "/advisor/dashboard", label: "Dashboard" },
          { to: "/advisor/profile", label: "Profile" },
          { to: "/activity", label: "Agent Activity" },
          { to: "/advisor/groups", label: "Groups" },
          { to: "/advisor/credibility", label: "Credibility" },
          { to: "/advisor/trainings", label: "Trainings" },
          { to: "/advisor/earnings", label: "Earnings" },
          { to: "/sessions", label: "Sessions" },
        ];
      case "admin":
        return [
          { to: "/admin/dashboard", label: "Dashboard" },
          { to: "/admin/profile", label: "Profile" },
          { to: "/admin/agents", label: "Agent Activity" },
        ];
      default:
        return [
          { to: "/#advisors", label: "Advisors" },
          { to: "/#startups", label: "Startups" },
          { to: "/#our-story", label: "Our Story" },
          { to: "/#work-with-us", label: "Work With Us" },
          { to: "/#blogs", label: "Blogs" },
        ];
    }
  })();

  const handleNavClick = (e: React.MouseEvent, to: string) => {
    setMobileMenuOpen(false);
    if (to.startsWith("/#")) {
      e.preventDefault();
      const elementId = to.replace("/#", "");
      if (window.location.pathname === "/") {
        const el = document.getElementById(elementId);
        if (el) {
          const headerEl = document.querySelector('.sticky') as HTMLElement | null;
          const headerHeight = headerEl ? headerEl.offsetHeight : 120;
          const bodyRect = document.body.getBoundingClientRect().top;
          const elementRect = el.getBoundingClientRect().top;
          const elementPosition = elementRect - bodyRect;
          const offsetPosition = elementPosition - headerHeight - 24;

          window.history.pushState(null, "", `/#${elementId}`);
          window.scrollTo({
            top: Math.max(0, offsetPosition),
            behavior: "smooth"
          });
          return;
        }
      } else {
        navigate(`/#${elementId}`);
        return;
      }
    }
  };

  return (
    <div className="w-full z-50 sticky top-0 font-sans">
      {tickerVisible && (
        <div className="w-full bg-slate-50 text-slate-600 border-b border-slate-200 dark:bg-[#040714] dark:text-slate-300 dark:border-slate-800/80 px-4 sm:px-8 xl:px-14 py-2 flex items-center justify-between gap-4 whitespace-nowrap overflow-hidden text-xs tracking-wide">
          {/* Left Status Pill */}
          <div className="flex items-center gap-2">
            <span className="flex h-2 w-2 rounded-full bg-emerald-500" />
            <span className="text-slate-700 dark:text-slate-300 font-medium hidden sm:inline">
              MoneyMinds Platform
            </span>
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold sm:hidden">
              MoneyMinds
            </span>
            <span className="hidden xl:inline text-slate-400 dark:text-slate-600">•</span>
            <span className="hidden xl:inline text-slate-500 dark:text-slate-400">
              Real-Time Advisor Accuracy Audits
            </span>
          </div>

          {/* Center Live Crypto / Benchmark stats (Real Present-Time Numbers) */}
          <div className="hidden lg:flex items-center gap-4 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="flex items-center gap-1 tabular-nums">
              <span className="text-slate-800 dark:text-slate-200 font-semibold">BTC:</span>
              <span>{typeof headerStats?.btc === "number" ? `$${headerStats.btc.toLocaleString()}` : "Unavailable"}</span>
              <span className={typeof headerStats?.btcChange !== "number" ? "text-slate-500" : headerStats.btcChange < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400 font-semibold"}>
                ({typeof headerStats?.btcChange === "number" ? `${headerStats.btcChange >= 0 ? "+" : ""}${headerStats.btcChange.toFixed(1)}%` : "n/a"})
              </span>
            </span>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <span className="flex items-center gap-1 tabular-nums">
              <span className="text-slate-800 dark:text-slate-200 font-semibold">ETH:</span>
              <span>{typeof headerStats?.eth === "number" ? `$${headerStats.eth.toLocaleString()}` : "Unavailable"}</span>
              <span className={typeof headerStats?.ethChange !== "number" ? "text-slate-500" : headerStats.ethChange < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400 font-semibold"}>
                ({typeof headerStats?.ethChange === "number" ? `${headerStats.ethChange >= 0 ? "+" : ""}${headerStats.ethChange.toFixed(1)}%` : "n/a"})
              </span>
            </span>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
              {typeof headerStats?.startups === "number" ? `${headerStats.startups} Verified Startups` : "Verified Startups"}
            </span>
          </div>

          {/* Right Security & Access Pill */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 text-[11px]">
              <Lock className="h-3 w-3 text-slate-500 dark:text-slate-400" />
              <span className="hidden sm:inline">Private Investor Dealrooms</span>
              <span className="sm:hidden">Private Portal</span>
            </div>
            <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">|</span>
            <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400">
              {typeof window !== "undefined" && window.location.protocol === "https:" ? "HTTPS connection" : "Not using HTTPS"}
            </span>
          </div>
        </div>
      )}

      {/* --- SECTION 2: MAIN FULL-WIDTH NAVIGATION BAR --- */}
      <header className="w-full bg-white/95 dark:bg-[#070d1d]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800/80 px-4 sm:px-8 xl:px-14 transition-colors relative">
        <div className="w-full flex h-18 items-center justify-between relative">
          
          {/* 1. Left: Brand Logo & Title (Pure Real Logo - No box shade or outline) */}
          <div className="flex items-center">
            <Link to="/" className="flex items-center gap-3 group">
              <img
                src={logoImg}
                alt="MoneyMinds Shield Logo"
                className="h-10 w-10 sm:h-11 sm:w-11 object-contain"
              />
              <div className="flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-none">
                    Money<span className="text-emerald-700 dark:text-emerald-400">Minds</span>
                  </span>
                </div>
                <span className="text-[9px] sm:text-[10px] font-semibold text-slate-500 dark:text-slate-400 tracking-widest uppercase mt-1">
                  Audited Financial Intelligence
                </span>
              </div>
            </Link>
          </div>

          {/* 2. Center: Public or Role Tabs (DEAD CENTER OF NAVBAR) */}
          {!adminShell ? (
            <nav className="hidden lg:flex items-center justify-center gap-1 xl:gap-2 absolute left-1/2 -translate-x-1/2">
              {navLinks.map((link) => {
                const isActive =
                  location.pathname === link.to ||
                  (link.to !== "/" && !link.to.startsWith("/#") && location.pathname.startsWith(link.to));
                return (
                  <Link
                    key={link.to}
                    to={link.to}
                    onClick={(e) => handleNavClick(e, link.to)}
                    className={`group relative px-3.5 py-2.5 rounded-none text-sm font-medium tracking-wide transition-colors duration-300 ${
                      isActive ? "text-slate-900 dark:text-white" : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                    }`}
                  >
                    <span className="relative z-10 inline-block">
                      {link.label}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] bg-emerald-600 dark:bg-emerald-400 origin-left transition-transform duration-300 ease-out ${
                        isActive ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100"
                      }`}
                    />
                  </Link>
                );
              })}
            </nav>
          ) : null}

          {/* 3. Right: Action Elements (Theme Toggle, Auth, Join Platform) */}
          <div className="flex items-center gap-1.5 min-[380px]:gap-2 sm:gap-4">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className={`${adminShell ? "inline-flex" : "hidden sm:inline-flex"} text-slate-600 hover:text-slate-900 hover:bg-slate-100 border-slate-200 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/60 dark:border-slate-800 rounded-none h-10 w-10 border`}
            >
              {theme === "dark" ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-slate-600" />}
            </Button>

            {resolvedUserRole ? (
              <>
                <DropdownMenu open={showNotifications} onOpenChange={setShowNotifications}>
                  <DropdownMenuTrigger asChild>
                    <Button aria-label="Notifications" variant="ghost" size="icon" className="relative text-slate-600 hover:text-slate-900 hover:bg-slate-100 border-slate-200 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/60 dark:border-slate-800 rounded-none h-10 w-10 border">
                      <Bell className="h-4 w-4" />
                      {unreadCount > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 h-4 w-4 rounded-full bg-emerald-600 text-white text-[10px] flex items-center justify-center font-bold">
                          {unreadCount > 9 ? "9+" : unreadCount}
                        </span>
                      )}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-80 rounded-none bg-white border-slate-200 text-slate-800 dark:bg-[#0d1527] dark:border-slate-800 dark:text-slate-200 p-0">
                    <div className="flex items-center justify-between px-3 py-2">
                      <DropdownMenuLabel className="text-slate-900 dark:text-white p-0">Notifications</DropdownMenuLabel>
                      {unreadCount > 0 && (
                        <Button variant="ghost" size="sm" className="text-xs h-auto py-1 text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300" onClick={handleMarkAllRead}>
                          <Check className="h-3 w-3 mr-1" />
                          Mark all read
                        </Button>
                      )}
                    </div>
                    <DropdownMenuSeparator className="bg-slate-200 dark:bg-slate-800" />
                    <div className="max-h-80 overflow-y-auto">
                      {notifications.length > 0 ? (
                        notifications.slice(0, 10).map((notification) => (
                          <DropdownMenuItem
                            key={notification.id}
                            onClick={() => handleMarkRead(notification.id)}
                            className={`flex flex-col items-start gap-1 p-3 cursor-pointer focus:bg-slate-100 dark:focus:bg-slate-800 ${
                              !notification.read ? "bg-emerald-50 text-slate-900 dark:bg-cyan-950/30 dark:text-white" : "hover:bg-slate-50 text-slate-700 dark:hover:bg-slate-800/50 dark:text-slate-300"
                            }`}
                          >
                            <span className="font-medium text-sm">{notification.title}</span>
                            <span className="text-xs text-slate-500 dark:text-slate-400">{notification.message}</span>
                          </DropdownMenuItem>
                        ))
                      ) : (
                        <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">No notifications</div>
                      )}
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>

                {/* User Account Menu */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="flex items-center gap-2 pl-2 pr-3 h-10 min-w-0 rounded-none bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-900 dark:bg-slate-800/40 dark:hover:bg-slate-800 dark:border-slate-700/60 dark:text-white">
                      <div className="h-6 w-6 rounded-none bg-emerald-600 flex items-center justify-center text-white text-xs font-bold">
                        {resolvedUserName.charAt(0).toUpperCase()}
                      </div>
                      <span className="text-xs font-medium max-w-[100px] truncate hidden md:inline">{resolvedUserName}</span>
                      <ChevronDown className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56 rounded-none bg-white border-slate-200 text-slate-800 dark:bg-[#0d1527] dark:border-slate-800 dark:text-slate-200 p-0">
                    <DropdownMenuLabel className="font-normal text-xs text-slate-500 dark:text-slate-400 px-3 py-2.5">
                      Signed in as <strong className="text-slate-900 dark:text-white block truncate mt-0.5">{resolvedUserName}</strong>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator className="bg-slate-200 dark:bg-slate-800 m-0" />
                    <DropdownMenuItem asChild className="rounded-none px-3 py-2.5">
                      <Link to={resolvedUserRole === "admin" ? "/admin/profile" : `/${resolvedUserRole}/profile`} className="cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                        <User className="h-4 w-4 mr-2" /> View Profile
                      </Link>
                    </DropdownMenuItem>
                    {resolvedUserRole !== "admin" && (
                      <>
                        <DropdownMenuItem asChild className="rounded-none px-3 py-2.5">
                          <Link to="/messages" className="cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                            <MessageSquare className="h-4 w-4 mr-2" /> Messages
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild className="rounded-none px-3 py-2.5">
                          <Link to="/sessions" className="cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                            <Calendar className="h-4 w-4 mr-2" /> Sessions
                          </Link>
                        </DropdownMenuItem>
                      </>
                    )}
                    {resolvedUserRole !== "admin" && (
                      <DropdownMenuItem asChild className="rounded-none px-3 py-2.5">
                        <Link to="/account/privacy" className="cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                          <User className="h-4 w-4 mr-2" /> Your data
                        </Link>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator className="bg-slate-200 dark:bg-slate-800 m-0" />
                    <DropdownMenuItem onClick={handleLogout} className="rounded-none px-3 py-2.5 cursor-pointer text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/20">
                      Log out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : (
              <div className="hidden sm:flex items-center gap-3">
                <Link to="/login">
                  <Button variant="ghost" className="text-sm font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 border-slate-200 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/60 dark:border-slate-800/60 rounded-none px-4 h-10 border transition-colors">
                    Log In
                  </Button>
                </Link>
                
                <Link to="/apply" className="relative inline-flex items-center justify-center group">
                  <div className="relative flex items-center gap-2 px-5 py-2.5 rounded-none bg-emerald-700 hover:bg-emerald-800 text-white dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-slate-950 font-semibold text-xs sm:text-sm transition-colors cursor-pointer">
                    <span>Join Platform</span>
                    <ArrowRight className="h-3.5 w-3.5 transform group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </Link>
              </div>
            )}

            {/* Mobile Menu Toggle */}
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden text-slate-600 hover:text-slate-900 hover:bg-slate-100 border-slate-200 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/60 dark:border-slate-800 rounded-none h-10 w-10 border"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            >
              <Menu className="h-5 w-5" />
            </Button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-[#070d1d] px-6 py-5 shadow-lg animate-in slide-in-from-top-2 duration-200">
            <nav className="flex flex-col gap-2">
              {navLinks.map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  onClick={(e) => handleNavClick(e, link.to)}
                  className="text-sm font-medium text-slate-700 hover:text-slate-900 hover:border-emerald-600 hover:bg-slate-50 dark:text-slate-200 dark:hover:text-white dark:hover:border-emerald-400 dark:hover:bg-slate-800/50 border-l-2 border-transparent rounded-none px-4 py-3 transition-all duration-200"
                >
                  {link.label}
                </Link>
              ))}
              {!resolvedUserRole && (
                <div className="pt-4 mt-2 border-t border-slate-200 dark:border-slate-800 flex flex-col gap-2.5">
                  <Link to="/login" onClick={() => setMobileMenuOpen(false)} className="text-center py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 border-slate-200 dark:text-slate-300 dark:hover:bg-slate-800 dark:border-slate-700 rounded-xl border">
                    Log In
                  </Link>
                  <Link to="/apply" onClick={() => setMobileMenuOpen(false)}>
                    <Button className="w-full bg-emerald-700 hover:bg-emerald-800 text-white dark:bg-emerald-500 dark:text-slate-950 font-semibold text-sm rounded-none py-3">
                      Join Platform
                    </Button>
                  </Link>
                </div>
              )}
            </nav>
          </div>
        )}
      </header>
    </div>
  );
}
