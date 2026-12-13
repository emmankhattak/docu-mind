import "./globals.css";
import AmbientWaves from "../components/AmbientWaves";
export const metadata={title:"DocuMind | Research intelligence",description:"Grounded multi-document research"};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body><AmbientWaves />{children}</body></html>}
