import Header from "./components/Header";
import Hero from "./components/Hero";
import WhyWeb from "./components/WhyWeb";
import Specialties from "./components/Specialties";
import Plans from "./components/Plans";
import Portfolio from "./components/Portfolio";
import Downloads from "./components/Downloads";
import { fetchPublicDownloadCatalog } from "./lib/downloadCatalog";
import HowWeWork from "./components/HowWeWork";
import FAQ from "./components/FAQ";
import CTAClose from "./components/CTAClose";
import Footer from "./components/Footer";
import WhatsAppFloatingButton from "./components/WhatsAppButton";

export default async function Home() {
  const catalog = await fetchPublicDownloadCatalog();
  return (
    <>
      <Header />
      <main id="main-content">
        <Hero />
        <WhyWeb />
        <Specialties />
        <Plans />
        <Portfolio />
        <Downloads catalog={catalog ?? undefined} />
        <HowWeWork />
        <FAQ />
        <CTAClose />
      </main>
      <Footer />
      <WhatsAppFloatingButton />
    </>
  );
}
