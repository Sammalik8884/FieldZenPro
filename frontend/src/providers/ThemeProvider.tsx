import { createContext, useContext, useEffect, useState } from "react";

type Theme = "light" | "dark" | "system";

type ThemeProviderProps = {
    children: React.ReactNode;
    defaultTheme?: Theme;
    storageKey?: string;
};

type ThemeProviderState = {
    theme: Theme;
    setTheme: (theme: Theme) => void;
};

const ThemeProviderContext = createContext<ThemeProviderState>({
    theme: "light",
    setTheme: () => null,
});

export function ThemeProvider({
    children,
    defaultTheme = "light",
    storageKey = "fzp-ui-theme",
    ...props
}: ThemeProviderProps) {
    const [theme, setTheme] = useState<Theme>(() => {
        const stored = localStorage.getItem(storageKey) as Theme | null;
        return stored === "light" ? "light" : defaultTheme;
    });

    useEffect(() => {
        const root = window.document.documentElement;
        root.classList.remove("dark");
        root.classList.add("light");
    }, [theme]);

    return (
        <ThemeProviderContext.Provider
            {...props}
            value={{
                theme: "light",
                setTheme: (next: Theme) => {
                    localStorage.setItem(storageKey, next);
                    setTheme("light");
                },
            }}
        >
            {children}
        </ThemeProviderContext.Provider>
    );
}

export const useTheme = () => useContext(ThemeProviderContext);
