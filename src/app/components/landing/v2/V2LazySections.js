"use client";

import dynamic from 'next/dynamic';
import ViewportLazySection from '../../shared/ViewportLazySection';
import { otherSites } from '@/lib/sites';

const V2Projects = dynamic(() => import('./V2Projects'), { loading: () => <div className="h-[760px]" /> });
const V2Blogs = dynamic(() => import('./V2Blogs'), { loading: () => <div className="h-[720px]" /> });
const V2Network = dynamic(() => import('./V2Network'), { loading: () => <div className="h-[680px]" /> });
const V2Continue = dynamic(() => import('./V2Continue'), { loading: () => <div className="h-[640px]" /> });

// The v2 chapters are full-bleed and draw their own hairline separators,
// so no Divider elements between them.
export default function V2LazySections({ projectsData, blogsData, config }) {
  return (
    <>
      <ViewportLazySection id="v2-projects" placeholderHeight={760} rootMargin="420px 0px">
        <V2Projects data={projectsData} config={config} />
      </ViewportLazySection>

      {/* Empty or hidden from the header (home.tsx passes []): no chapter, not even a placeholder. */}
      {Array.isArray(blogsData) && blogsData.length > 0 && (
        <ViewportLazySection id="v2-blogs" placeholderHeight={720} rootMargin="420px 0px">
          <V2Blogs blogs={blogsData} config={config} />
        </ViewportLazySection>
      )}

      {otherSites(config).length > 0 && (
        <ViewportLazySection id="v2-network" placeholderHeight={680} rootMargin="420px 0px">
          <V2Network config={config} />
        </ViewportLazySection>
      )}

      <ViewportLazySection id="v2-continue" placeholderHeight={640} rootMargin="420px 0px">
        <V2Continue config={config} />
      </ViewportLazySection>
    </>
  );
}
