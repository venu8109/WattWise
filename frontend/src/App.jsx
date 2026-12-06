import { Suspense, lazy, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import {
  clearAccessToken,
  getSavedAccessToken,
  getCurrentUser,
  isMockMode,
  saveAccessToken,
} from "./api/client.js";
import LoginPage from "./pages/LoginPage.jsx";
import { usePreferences } from "./store/usePreferences.js";

const DashboardPage = lazy(() => import("./pages/DashboardPage.jsx"));
const PredictionsPage = lazy(() => import("./pages/PredictionsPage.jsx"));
const ExplainabilityPage = lazy(() => import("./pages/ExplainabilityPage.jsx"));
const RecommendationsPage = lazy(() => import("./pages/RecommendationsPage.jsx"));
const ModelComparisonPage = lazy(() => import("./pages/ModelComparisonPage.jsx"));
const DataPage = lazy(() => import("./pages/DataPage.jsx"));
const ReportsPage = lazy(() => import("./pages/ReportsPage.jsx"));
const SettingsPage = lazy(() => import("./pages/SettingsPage.jsx"));

export default function App() {
  const queryClient = useQueryClient();
  const theme = usePreferences((state) => state.theme);
  const accent = usePreferences((state) => state.accent);
  const setAccent = usePreferences((state) => state.setAccent);
  const location = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(() => {
    const key = isMockMode ? "wattwise-demo-user" : "wattwise-user";
    return localStorage.getItem(key) || sessionStorage.getItem(key);
  });
  const [authReady, setAuthReady] = useState(isMockMode);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const activeAccent = accent === "orange" ? "amber" : accent;
    document.documentElement.dataset.accent = activeAccent;
    if (activeAccent !== accent) setAccent(activeAccent);
  }, [accent, setAccent, theme]);

  useEffect(() => {
    if (isMockMode || !getSavedAccessToken()) {
      setAuthReady(true);
      return undefined;
    }

    let active = true;
    const userStorage = localStorage.getItem("wattwise-access-token")
      ? localStorage
      : sessionStorage;
    getCurrentUser()
      .then(({ user: profile }) => {
        if (active) {
          const displayName = profile.display_name || profile.email.split("@")[0];
          userStorage.setItem("wattwise-user", displayName);
          setUser(displayName);
        }
      })
      .catch((error) => {
        if (error.response?.status === 401 || error.response?.status === 404) {
          clearAccessToken();
          localStorage.removeItem("wattwise-user");
          sessionStorage.removeItem("wattwise-user");
          if (active) setUser(null);
        } else {
          console.error("Could not validate the saved Watt-Wise session.", error);
        }
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!user && location.pathname !== "/") {
      navigate("/", { replace: true });
    } else if (user && location.pathname === "/") {
      navigate("/dashboard", { replace: true });
    } else if (user && !["/dashboard", "/predictions", "/explainability", "/recommendations", "/model-comparison", "/data", "/reports", "/settings"].includes(location.pathname)) {
      navigate("/dashboard", { replace: true });
    }
  }, [authReady, location.pathname, navigate, user]);

  function login(session, rememberMe) {
    queryClient.clear();
    const displayName = session.user.display_name || session.user.email.split("@")[0];
    const userStorage = rememberMe ? localStorage : sessionStorage;
    const otherStorage = rememberMe ? sessionStorage : localStorage;
    otherStorage.removeItem(isMockMode ? "wattwise-demo-user" : "wattwise-user");
    if (session.access_token) {
      saveAccessToken(session.access_token, rememberMe);
      userStorage.setItem("wattwise-user", displayName);
    } else {
      userStorage.setItem("wattwise-demo-user", displayName);
    }
    setUser(displayName);
    navigate("/dashboard", { replace: true });
  }

  function logout() {
    queryClient.clear();
    clearAccessToken();
    localStorage.removeItem("wattwise-demo-user");
    sessionStorage.removeItem("wattwise-demo-user");
    localStorage.removeItem("wattwise-user");
    sessionStorage.removeItem("wattwise-user");
    setUser(null);
    navigate("/", { replace: true });
  }

  if (!authReady) {
    return <div className="dashboard-loading-screen" role="status">Restoring your Watt-Wise session…</div>;
  }

  return (
    <AnimatePresence mode="wait">
      {!user ? (
        <motion.div key="login" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <LoginPage onLogin={login} />
        </motion.div>
      ) : (
        <motion.div key={location.pathname} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <Suspense fallback={<div className="dashboard-loading-screen" role="status">Preparing your energy dashboard…</div>}>
            {location.pathname === "/predictions"
              ? <PredictionsPage user={user} onLogout={logout} />
              : location.pathname === "/explainability"
                ? <ExplainabilityPage user={user} onLogout={logout} />
                : location.pathname === "/recommendations"
                  ? <RecommendationsPage user={user} onLogout={logout} />
                    : location.pathname === "/model-comparison"
                      ? <ModelComparisonPage user={user} onLogout={logout} />
                      : location.pathname === "/data"
                        ? <DataPage user={user} onLogout={logout} />
                        : location.pathname === "/reports"
                          ? <ReportsPage user={user} onLogout={logout} />
                          : location.pathname === "/settings"
                            ? <SettingsPage user={user} onLogout={logout} />
                : <DashboardPage user={user} onLogout={logout} />}
          </Suspense>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
