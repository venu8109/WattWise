import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  BarChart3,
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Database,
  FileChartColumnIncreasing,
  Gauge,
  Lightbulb,
  LogOut,
  Menu,
  Settings2,
  Sparkles,
  Zap,
} from "lucide-react";
import toast from "react-hot-toast";
import ThemeToggle from "../ui/ThemeToggle.jsx";

const navigation = [
  { label: "Dashboard", icon: Gauge, route: "/dashboard" },
  { label: "Predictions", icon: Activity, route: "/predictions" },
  { label: "Explainability", icon: Sparkles, route: "/explainability" },
  { label: "Recommendations", icon: Lightbulb, route: "/recommendations" },
  { label: "Model comparison", icon: BarChart3, route: "/model-comparison" },
  { label: "Data", icon: Database, route: "/data" },
  { label: "Reports", icon: FileChartColumnIncreasing, route: "/reports" },
];

export default function DashboardLayout({ user, onLogout, activePage = "Dashboard", children }) {
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [sidebarFocused, setSidebarFocused] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const compact = collapsed && !sidebarHovered && !sidebarFocused;
  const hoverExpanded = sidebarHovered || sidebarFocused;

  function selectNavigation(item) {
    if (item.route) {
      navigate(item.route);
    } else {
      toast(`${item.label} will be available in a later project step.`);
    }
    setMobileOpen(false);
  }

  return (
    <div className={`app-shell ${collapsed ? "sidebar-collapsed" : ""} ${collapsed && hoverExpanded ? "sidebar-pushing-content" : ""}`}>
      {mobileOpen && <button className="sidebar-backdrop" onClick={() => setMobileOpen(false)} aria-label="Close navigation" />}
      <aside
        className={`sidebar ${mobileOpen ? "mobile-open" : ""} ${hoverExpanded ? "sidebar-hover-expanded" : ""}`}
        aria-label="Main navigation"
        onMouseLeave={() => setSidebarHovered(false)}
        onFocusCapture={(event) => {
          if (collapsed && event.target.closest(".sidebar-collapse")) setSidebarFocused(true);
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setSidebarFocused(false);
        }}
      >
        <div className="sidebar-brand">
          <a className="brand-lockup" href="/" aria-label="Watt-Wise home">
            <span className="brand-mark"><Zap size={18} fill="currentColor" /></span>
            {!compact && <span>Watt<span className="brand-light">-Wise</span></span>}
          </a>
          <button
            className="sidebar-collapse"
            onMouseEnter={() => {
              if (collapsed) setSidebarHovered(true);
            }}
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
          </button>
        </div>

        <div className="home-switcher">
          <span className="home-avatar"><Zap size={16} /></span>
          {!compact && <><span className="home-switcher-text"><b>My home</b><small>Residential</small></span><ChevronDown size={15} /></>}
        </div>

        <p className="sidebar-section-label">{!compact && "WORKSPACE"}</p>
        <nav className="sidebar-nav">
          {navigation.map((item) => {
            const Icon = item.icon;
            return (
              <button
                type="button"
                key={item.label}
                className={`nav-item ${item.label === activePage ? "active" : ""}`}
                onClick={() => selectNavigation(item)}
                aria-current={item.label === activePage ? "page" : undefined}
                title={compact ? item.label : undefined}
              >
                <Icon size={18} strokeWidth={item.label === activePage ? 2.2 : 1.8} />
                {!compact && <span>{item.label}</span>}
                {!compact && !item.route && <i className="nav-soon">soon</i>}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-spacer" />
        {!compact && (
          <div className="sidebar-tip">
            <span className="tip-icon"><Sparkles size={16} /></span>
            <b>A little insight goes a long way.</b>
            <span>See how small schedule changes can reduce your energy bill.</span>
            <button type="button" onClick={() => toast("Recommendations are coming in a later step.")}>Explore insights <ChevronRight size={14} /></button>
          </div>
        )}
        <button
          type="button"
          className={`nav-item sidebar-settings ${activePage === "Settings" ? "active" : ""}`}
          onClick={() => navigate("/settings")}
          aria-current={activePage === "Settings" ? "page" : undefined}
          title={compact ? "Settings" : undefined}
        >
          <Settings2 size={18} /> {!compact && <span>Settings</span>}
        </button>
        <button type="button" className="nav-item sidebar-settings" onClick={() => toast("Help content will be added with the full dashboard.")} title={compact ? "Help & support" : undefined}>
          <CircleHelp size={18} /> {!compact && <span>Help & support</span>}
        </button>
        <div className="sidebar-profile">
          <span className="profile-avatar">{user.slice(0, 1).toUpperCase()}</span>
          {!compact && <span className="profile-name"><b>{user}</b><small>Home owner</small></span>}
          <button className="profile-logout" type="button" onClick={onLogout} aria-label="Sign out" title="Sign out"><LogOut size={16} /></button>
        </div>
      </aside>

      <div className="app-main">
        {activePage === "Dashboard" && (
          <div className="app-backdrop-clip" aria-hidden="true">
            <svg className="app-backdrop-art" viewBox="0 0 520 360" fill="none">
              <circle cx="405" cy="82" r="36" fill="currentColor" opacity=".18" />
              <path d="M66 183 246 55l180 128v145H66V183Z" fill="currentColor" opacity=".035" />
              <path d="m52 190 194-138 194 138M79 180v153h339V180M55 333h390" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              <path d="m136 132 96-68 75 54-96 68-75-54Z" fill="currentColor" opacity=".13" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
              <path d="m171 138 77-55m-50 73 77-55m-103 18 76 54m-51-72 76 54" stroke="currentColor" strokeWidth="1.5" opacity=".72" />
              <path d="M120 226h73v62h-73zm207-1h52v53h-52zM253 251h39v82h-39z" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
              <path d="M156 227v61m207-53v36m-110 0h39M93 333v-34l-22 8 22-38 22 38-22-8m312 34v-34l-22 8 22-38 22 38-22-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M29 333h462" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity=".55" />
            </svg>
          </div>
        )}
        <header className="app-topbar">
          <button className="mobile-menu" type="button" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu size={19} /></button>
          <div className="topbar-crumb"><span>Workspace</span><i>/</i><b>{activePage}</b></div>
          <div className="topbar-actions">
            <span className="live-status"><i /> Local analytics</span>
            <ThemeToggle />
            <div className="notification-wrap">
              <button type="button" className={`topbar-icon ${notificationsOpen ? "selected" : ""}`} aria-label="Notifications" aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen(!notificationsOpen)}>
                <Bell size={18} /><i className="notification-dot" />
              </button>
              {notificationsOpen && (
                <div className="notification-popover">
                  <div className="popover-heading"><b>Notifications</b><span>1 new</span></div>
                  <div className="notification-item"><span className="notification-symbol"><Zap size={15} /></span><span><b>Peak demand expected</b><small>Energy use often rises around 7 PM. Consider shifting flexible appliances.</small><em>Just now · Energy insight</em></span></div>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="dashboard-main">{children}</main>
      </div>
    </div>
  );
}
