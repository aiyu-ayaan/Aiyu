// /network: every site in Admin → Network (server/src/web.rs `network`).
import NetworkPage from '@/app/components/network/NetworkPage';
import { usePageData } from '../pageData';
import { NotFound } from '../NotFound';
import { Pending } from './site';

export default function Page() {
  const { page, status, loading } = usePageData<{ config: unknown }>();
  if (loading) return <Pending />;
  if (status === 404 || !page) return <NotFound />;
  return <NetworkPage config={page.config} />;
}
