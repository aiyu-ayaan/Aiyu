"use client";

import React, { useMemo, useRef } from 'react';
import Link from 'next/link';
import { getReadTime, stripMarkdown } from '../../blogs/blogUtils';
import { getBlogPath } from '@/lib/publicPaths';
import useDevicePerformance from '../../../hooks/useDevicePerformance';
import { useV2Fx } from './gsap3d';
import SceneBackdrop from './SceneBackdrop';
import StoryChapter from './StoryChapter';
import TermHead from './TermHead';
import { v2PublicPath } from '@/lib/siteVersion';

const SHOWN = 3;
const ACCENTS = ['var(--accent-purple)', 'var(--accent-pink)', 'var(--accent-cyan)'];
// The `note` film: 6.5 s; its opening (date, page, title) ends at 2.4 s and plays with the scene change.
const FILM = { film: 'note', duration: 6.5, introEnd: 2.4, pace: 26 };

const clip = (text, max) => {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1).trim()}…` : value;
};

const postTime = (blog) => new Date(blog?.createdAt || blog?.date || 0).getTime();

function toScene(blog, index, total, config) {
  const date = new Date(blog?.date || blog?.createdAt);
  const valid = !Number.isNaN(date.getTime());
  const excerpt = blog?.excerpt || stripMarkdown(blog?.content);
  const read = blog?.readTime || getReadTime(blog?.content);
  const slug = blog?.slug || blog?._id;
  return {
    chapter: {
      ...FILM,
      id: `note-${slug}`,
      label: blog?.title,
      eyebrow: `Notes · ${read}`,
      when: valid ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'note',
      title: blog?.title,
      body: clip(excerpt, 220),
      accent: ACCENTS[index % ACCENTS.length],
      link: { href: v2PublicPath(config, getBlogPath(blog)), label: 'read note' },
    },
    params: {
      title: clip(blog?.title, 90),
      excerpt: clip(excerpt, 200),
      day: valid ? String(date.getDate()) : '',
      month: valid ? date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '',
      read,
      tags: (Array.isArray(blog?.tags) ? blog.tags : []).slice(0, 4).map((t) => clip(t, 20)).join('|'),
      slug: clip(slug, 36),
      i: index + 1,
      n: total,
      next: index + 1 < total ? 'next note' : 'all notes below',
    },
  };
}

/**
 * Home chapter: the latest notes, told like the rest of the story. A shell
 * prompt opens the chapter, then each post is a pinned, scroll-scrubbed
 * HyperFrames scene (the one `note` film, fed that post's title, date,
 * excerpt and tags). Home leaves the chapter out when there are no posts or
 * the header hides blogs, so this only renders with something to show.
 */
const V2Blogs = ({ blogs, config }) => {
  const introRef = useRef(null);
  const { prefersReducedMotion } = useDevicePerformance();
  useV2Fx(introRef, { reducedMotion: prefersReducedMotion });

  const scenes = useMemo(() => {
    const recent = (Array.isArray(blogs) ? [...blogs] : []).sort((a, b) => postTime(b) - postTime(a)).slice(0, SHOWN);
    return recent.map((blog, index) => toScene(blog, index, recent.length, config));
  }, [blogs, config]);

  if (scenes.length === 0) return null;

  return (
    <section className="relative" style={{ borderTop: '1px solid var(--hairline)' }}>
      <div ref={introRef} className="relative isolate overflow-hidden pt-20 pb-12 sm:pt-28 sm:pb-16">
        <SceneBackdrop accent="var(--accent-purple)" side="right" />
        <div className="mx-auto w-full max-w-7xl px-6 lg:px-10">
          <TermHead
            path="~/notes"
            command={`ls -t | head -${scenes.length}`}
            title="Notes from the workbench."
            kicker="Practical notes, tutorials, and reflections from projects and day-to-day engineering."
            accent="var(--accent-purple)"
          />
        </div>
      </div>

      {/* Sibling sections: each scene's cut reaches back to the one before it. */}
      <div className="relative">
        {scenes.map(({ chapter, params }, index) => (
          <StoryChapter key={chapter.id} chapter={chapter} index={index} total={scenes.length} params={params} />
        ))}
      </div>

      <div className="mx-auto w-full max-w-7xl px-6 py-14 lg:px-10">
        <Link
          href={v2PublicPath(config, '/blogs')}
          className="font-mono text-sm underline-offset-4 hover:underline"
          style={{ color: 'var(--accent-purple)' }}
        >
          → all posts
        </Link>
      </div>
    </section>
  );
};

export default V2Blogs;
