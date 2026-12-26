// App shell: the client half of src/app/layout.js (theme, boot screen, global enhancements, analytics) plus the
// routes this app owns. Server-side values (GA id, AdSense, logo) come from the Rust server in #__DATA__.
import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { ThemeProvider } from '@/app/context/ThemeContext';
import BootLoader from '@/app/components/shared/BootLoader';
import ClientEnhancements from '@/app/components/shared/ClientEnhancements';
import WebMCPTools from '@/app/components/agent/WebMCPTools';
import DynamicLiveCommitStream from '@/app/components/shared/DynamicLiveCommitStream';
// Neutral file name: ad blockers refuse a dev-server module called GoogleAnalytics.js, which blanks the whole app.
import GoogleAnalytics from '@/app/components/SiteMeasure';
import UsageConsent from '@/app/components/shared/UsageConsent';
import Script from 'next/script';
import { BlogsIndex, SiteLayout } from './routes/site';
import { adminRoutes } from './routes/admin';

// Route chunks: a page only downloads its own code.
const GamesLayout = lazy(() => import('./routes/games').then((m) => ({ default: m.GamesLayout })));
const GamesIndex = lazy(() => import('./routes/games').then((m) => ({ default: m.GamesIndex })));
const GamePage = lazy(() => import('./routes/games').then((m) => ({ default: m.GamePage })));
const BlogDetail = lazy(() => import('./routes/blogDetail'));
const AboutMe = lazy(() => import('./routes/aboutMe'));
const Apps = lazy(() => import('./routes/apps'));
const Projects = lazy(() => import('./routes/projects'));
const ProjectDetail = lazy(() => import('./routes/projectDetail'));
const AppDetail = lazy(() => import('./routes/appDetail'));
const Gallery = lazy(() => import('./routes/gallery'));
const GitHub = lazy(() => import('./routes/github'));
const Network = lazy(() => import('./routes/network'));
const Contact = lazy(() => import('./routes/contact'));
const AiHub = lazy(() => import('./routes/aiHub'));
const AiSection = lazy(() => import('./routes/aiSection'));
const Sitemap = lazy(() => import('./routes/sitemap'));
const Home = lazy(() => import('./routes/home'));
const LegalApp = lazy(() => import('./routes/legalApp'));
const DesktopPage = lazy(() => import('./routes/desktop'));
const LegalDoc = lazy(() => import('./routes/legalDoc'));
import { NotFound } from './NotFound';

export type BootData = {
  logoText?: string | null;
  gaId?: string | null;
  dwell?: { url: string; appKey: string; version: string } | null;
  adsenseClientId?: string | null;
  status?: number;
  shell?: unknown;
  page?: unknown;
};

export function App({ data }: { data: BootData }) {
  return (
    <BrowserRouter>
      <BootLoader host={data.logoText} />
      {data.adsenseClientId && (
        <Script
          src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(data.adsenseClientId)}`}
          crossOrigin="anonymous"
          strategy="lazyOnload"
        />
      )}
      <GoogleAnalytics gaId={data.gaId} />
      <ThemeProvider>
        <div className="relative z-0">
          <ClientEnhancements />
          <WebMCPTools />
          <DynamicLiveCommitStream />
          {data.dwell && <UsageConsent options={data.dwell} status={data.status} />}
          <Suspense fallback={null}>
          <Routes>
            <Route path="/games" element={<GamesLayout />}>
              <Route index element={<GamesIndex />} />
              <Route path=":slug" element={<GamePage />} />
            </Route>
            <Route element={<SiteLayout />}>
              <Route path="/blogs" element={<BlogsIndex />} />
              <Route path="/blogs/:id" element={<BlogDetail />} />
              <Route path="/about-me" element={<AboutMe />} />
              <Route path="/apps" element={<Apps />} />
              <Route path="/apps/:id" element={<AppDetail />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/projects/:id" element={<ProjectDetail />} />
              <Route path="/gallery" element={<Gallery />} />
              <Route path="/github" element={<GitHub />} />
              <Route path="/network" element={<Network />} />
              <Route path="/contact-us" element={<Contact />} />
              <Route path="/ai" element={<AiHub />} />
              <Route path="/ai/:section" element={<AiSection />} />
              <Route path="/sitemap" element={<Sitemap />} />
              <Route path="/" element={<Home />} />
              {/* Legal pages: the server only sends real legal apps here (links to them are full loads). */}
              <Route path="/:legalApp" element={<LegalApp />} />
              <Route path="/:legalApp/:legalDoc" element={<LegalDoc />} />
            </Route>
            {adminRoutes}
            <Route path="/desktop" element={<DesktopPage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </div>
      </ThemeProvider>
    </BrowserRouter>
  );
}
