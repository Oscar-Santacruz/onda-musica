import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "Música",
  description: "Tus MP3, videos y playlists de YouTube y YouTube Music en un solo lugar.",
  icons: {icon: "/icon.svg"}
}
export default function Layout({children}: {children: React.ReactNode}){
  return <html lang="es"><body>{children}</body></html>
}
