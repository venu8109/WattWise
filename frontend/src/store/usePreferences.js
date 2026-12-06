import { create } from "zustand";
import { persist } from "zustand/middleware";

function getInitialTheme() {
  return "dark";
}

export const usePreferences = create(
  persist(
    (set) => ({
      theme: getInitialTheme(),
      accent: "green",
      defaultReportRange: "7d",
      setTheme: (theme) => set({ theme }),
      toggleTheme: () =>
        set((state) => ({ theme: state.theme === "dark" ? "light" : "dark" })),
      setAccent: (accent) => set({ accent }),
      setDefaultReportRange: (defaultReportRange) => set({ defaultReportRange }),
      resetPreferences: () => set({
        theme: getInitialTheme(),
        accent: "green",
        defaultReportRange: "7d",
      }),
    }),
    {
      name: "wattwise-preferences",
      partialize: (state) => ({
        theme: state.theme,
        accent: state.accent,
        defaultReportRange: state.defaultReportRange,
      }),
    },
  ),
);
