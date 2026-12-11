import { LIFE_STORY } from '../../../data/lifeStory';

// Home chapters after the film, in page order: the life story first (ids
// are its chapter sections), then the lazy-section wrappers. Shared by the
// SceneHud progress bars, the section rail and the 3D flythrough.
export const HOME_CHAPTERS = [
    ...LIFE_STORY.map((chapter) => ({ id: `story-${chapter.id}`, label: chapter.label, accent: chapter.accent, story: true })),
    { id: 'v2-snapshot', label: 'system', accent: 'var(--status-success)' },
    { id: 'v2-status', label: 'status', accent: 'var(--accent-purple)' },
    { id: 'v2-projects', label: 'projects', accent: 'var(--accent-cyan)' },
    { id: 'v2-blogs', label: 'notes', accent: 'var(--accent-purple)' },
    { id: 'v2-network', label: 'network', accent: 'var(--accent-orange)' },
    { id: 'v2-continue', label: 'continue', accent: 'var(--accent-pink)' },
];

/**
 * Page y to land on for a chapter. A story chapter still shows the previous
 * film through its first 40% of a viewport (StoryChapter's HANDOFF), so it
 * lands past that; the others land just under the fixed header.
 */
export function chapterTop(id) {
    const el = document.getElementById(id);
    if (!el) return null;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const story = HOME_CHAPTERS.find((c) => c.id === id)?.story;
    return story ? top + 0.4 * window.innerHeight : top - 64;
}
