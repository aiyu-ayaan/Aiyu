"use client";

/**
 * Home chapter: selected work, told the way the life story is told. A shell
 * prompt opens the chapter, then each featured project is its own pinned,
 * scroll-scrubbed HyperFrames scene (the one `project` film, fed that
 * project's data through its params), with the same rising cut between
 * scenes as the story chapters before it.
 *
 * Everything comes from the projects list, in admin order, so adding,
 * hiding or reordering a project changes the scenes without code. Each scene
 * keeps a real link to the project page above the film, and StoryChapter's
 * DOM card is the whole scene on reduced-motion and lite devices.
 */
import { useMemo, useRef } from 'react';
import Link from 'next/link';
import { FaArrowRight } from 'react-icons/fa6';
import useDevicePerformance from '../../../hooks/useDevicePerformance';
import { useV2Fx } from './gsap3d';
import SceneBackdrop from './SceneBackdrop';
import StoryChapter from './StoryChapter';
import TermHead from './TermHead';
import { compareProjects, formatCount, isSynced, normalizeStatus, statusAccent, sumRepoStat } from '../../projects/v2/repoDisplay';
import { v2PublicPath } from '@/lib/siteVersion';

// Each scene adds about 2.7 viewports of scroll, so the home page shows a few and links the rest.
const FEATURED_COUNT = 3;
// The `project` film: 8 s; its opening (title, description, window) ends at 1.9 s and plays with the scene change.
const FILM = { film: 'project', duration: 8, introEnd: 1.9, pace: 26 };

const clip = (text, max) => {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1).trim()}…` : value;
};

function toScene(project, index, total, projectsPath) {
  const slug = project?.slug || project?._id;
  const status = normalizeStatus(project?.status);
  const repo = isSynced(project) ? project.repoData : null;
  const meta = repo ? [repo.stars > 0 && `★ ${formatCount(repo.stars)}`, repo.language].filter(Boolean).join(' · ') : '';
  const stack = (project?.techStack || []).slice(0, 5);
  return {
    chapter: {
      ...FILM,
      id: `proj-${slug}`,
      label: project?.name,
      eyebrow: `Built · ${status}`,
      when: project?.year || status,
      title: project?.name,
      body: clip(project?.description, 260),
      accent: statusAccent(project?.status),
      image: project?.image || undefined,
      link: { href: `${projectsPath}/${slug}`, label: `open ${clip(project?.name, 24)}` },
    },
    params: {
      name: clip(project?.name, 40),
      desc: clip(project?.description, 190),
      year: clip(project?.year, 12),
      status,
      stack: stack.map((t) => clip(t, 22)).join('|'),
      meta,
      slug: clip(slug, 40),
      img: project?.image || '',
      i: index + 1,
      n: total,
      next: index + 1 < total ? 'next project' : 'more below',
    },
  };
}

const V2Projects = ({ data, config }) => {
  const introRef = useRef(null);
  const { prefersReducedMotion } = useDevicePerformance();
  useV2Fx(introRef, { reducedMotion: prefersReducedMotion });

  const projects = useMemo(() => (Array.isArray(data) ? [...data].sort(compareProjects) : []), [data]);
  const projectsPath = v2PublicPath(config, '/projects');
  const scenes = useMemo(() => {
    const featured = projects.slice(0, FEATURED_COUNT);
    return featured.map((project, index) => toScene(project, index, featured.length, projectsPath));
  }, [projects, projectsPath]);

  const totalStars = useMemo(() => sumRepoStat(projects, 'stars'), [projects]);
  const syncedCount = useMemo(() => projects.filter(isSynced).length, [projects]);
  const stackCount = useMemo(() => new Set(projects.flatMap((project) => project?.techStack || [])).size, [projects]);

  return (
    <section className="relative" style={{ borderTop: '1px solid var(--hairline)' }}>
      <div ref={introRef} className="relative isolate overflow-hidden pt-20 pb-12 sm:pt-28 sm:pb-16">
        <SceneBackdrop accent="var(--accent-cyan)" side="left" />
        <div className="mx-auto w-full max-w-7xl px-6 lg:px-10">
          <TermHead
            path="~/code"
            command="git log --oneline --all"
            title={config?.projectsTitle || 'Built in the open.'}
            accent="var(--accent-cyan)"
          />
          <p data-v2="rise" className="-mt-6 font-mono text-sm sm:-mt-10" style={{ color: 'var(--text-muted)' }}>
            <span data-counter={projects.length}>{projects.length}</span> projects
            {syncedCount > 0 && <> · <span data-counter={syncedCount}>{syncedCount}</span> live from GitHub</>}
            {totalStars > 0 && <> · {formatCount(totalStars)} stars</>}
            {' '}· <span data-counter={stackCount}>{stackCount}</span> technologies
          </p>
          {scenes.length === 0 && (
            <p className="py-16 font-mono text-sm" style={{ color: 'var(--text-muted)' }}>
              → No projects published yet.
            </p>
          )}
        </div>
      </div>

      {/* Sibling sections: each scene's cut reaches back to the one before it. */}
      {scenes.length > 0 && (
        <div className="relative">
          {scenes.map(({ chapter, params }, index) => (
            <StoryChapter key={chapter.id} chapter={chapter} index={index} total={scenes.length} params={params} />
          ))}
        </div>
      )}

      {projects.length > scenes.length && (
        <div className="mx-auto w-full max-w-7xl px-6 py-14 lg:px-10">
          <Link
            href={projectsPath}
            className="inline-flex items-center gap-2 font-mono text-sm uppercase tracking-[0.2em] underline-offset-4 hover:underline"
            style={{ color: 'var(--accent-cyan)' }}
          >
            [ view all {projects.length} ]
            <FaArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </div>
      )}
    </section>
  );
};

export default V2Projects;
