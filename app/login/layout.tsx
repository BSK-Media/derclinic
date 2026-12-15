import type { Metadata } from "next";

// Logowanie pracowników to zwykle miejsce, w którym dodaje się aplikację do ekranu głównego iPhone'a.
// Bez własnych ikon iOS pokazywał szarą literę "D" — tu ustawiamy ikonę panelu (logo + ADMIN).
export const metadata: Metadata = {
  manifest: "/manifest-staff.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "DerClinic Panel",
  },
  icons: {
    icon: [{ url: "/icons/icon-admin-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon-admin.png" }],
  },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
