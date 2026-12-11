"use client";

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
    FaArrowUpRightFromSquare,
    FaArrowUp,
    FaFileArrowUp,
    FaFloppyDisk,
    FaImage,
    FaPlus,
    FaScaleBalanced,
    FaSpinner,
    FaWandMagicSparkles,
    FaXmark,
} from 'react-icons/fa6';
import { useAdminFeedback } from '@/app/components/admin/feedback/AdminFeedbackProvider';
import { APP_KINDS, HOSTED_KINDS, detectPlatforms, isHttpUrl, mergePlatforms, platformsOf } from '@/lib/appKinds';
import BlogLinkInput from './BlogLinkInput';
import { Badge, Field, Panel } from './ui';
import '@/app/styles/admin-projects.css';

/** Keep a custom stage; swap a stage from the other vocabulary (Production vs Stable) for the kind's first. */
const KNOWN_CHANNELS = new Set(APP_KINDS.flatMap((kind) => kind.channel.options));
const fitChannel = (kind, value) =>
    kind.channel.options.includes(value) || (value && !KNOWN_CHANNELS.has(value)) ? value : kind.channel.options[0];

const kindOf = (value) => APP_KINDS.find((kind) => kind.value === value) || APP_KINDS[0];
const newPlatform = (kind) => ({ kind: kind.value, label: '', provider: '', channel: kind.channel.options[0], url: '' });

const getStatusMeta = (status) => {
    const safeStatus = String(status || '').trim().toLowerCase();

    if (safeStatus === 'live') {
        return {
            tone: 'ok',
            label: 'Live',
            message: 'Serving public traffic',
        };
    }

    if (safeStatus === 'maintenance') {
        return {
            tone: 'warn',
            label: 'Maintenance',
            message: 'In a maintenance window',
        };
    }

    if (safeStatus === 'private') {
        return {
            tone: 'info',
            label: 'Private',
            message: 'Internal access only',
        };
    }

    return {
        tone: undefined,
        label: 'Archived',
        message: 'Retired or offline',
    };
};

export default function DeploymentForm({ initialData, isEdit = false, defaultProjectId = '' }) {
    const router = useRouter();
    const { toast } = useAdminFeedback();
    const [formData, setFormData] = useState({
        name: '',
        status: 'Live',
        description: '',
        blogLink: '',
        techStack: '',
        image: '',
        projectId: '',
    });
    const [projects, setProjects] = useState([]);
    const [legalApp, setLegalApp] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [uploadingFile, setUploadingFile] = useState(false);
    const [aiEnabled, setAiEnabled] = useState(false);
    const [aiGenerating, setAiGenerating] = useState(null);
    // Where the app ships, primary first: { kind, label (Other only), provider, channel, url }.
    const [platforms, setPlatforms] = useState([newPlatform(APP_KINDS[0])]);
    const primary = platforms[0];
    const primaryLabel = primary.kind === 'other' ? primary.label : kindOf(primary.kind).label;

    useEffect(() => {
        if (!initialData) return;

        // Apps saved before platforms existed read as one platform (kind inferred from type, then stack).
        setPlatforms(
            platformsOf(initialData).map((item) => ({
                kind: item.kind.value,
                label: item.kind.value === 'other' && item.label !== 'App' ? item.label : '',
                provider: item.provider,
                channel: fitChannel(item.kind, item.channel),
                url: item.url,
            }))
        );
        setFormData({
            ...initialData,
            techStack: Array.isArray(initialData.techStack) ? initialData.techStack.join(', ') : '',
            projectId: initialData.projectId || '',
        });
    }, [initialData]);

    const toggleKind = (kind) =>
        setPlatforms((list) => {
            if (!list.some((item) => item.kind === kind.value)) {
                // A new app's untouched default row gives way to the first real pick.
                const untouched = !isEdit && list.length === 1 && !list[0].url && !list[0].provider && !list[0].label;
                return untouched ? [newPlatform(kind)] : [...list, newPlatform(kind)];
            }
            return list.length > 1 ? list.filter((item) => item.kind !== kind.value) : list;
        });

    const updatePlatform = (index, field, value) =>
        setPlatforms((list) => list.map((item, i) => (i === index ? { ...item, [field]: value } : item)));

    const makePrimary = (index) => setPlatforms((list) => [list[index], ...list.filter((_, i) => i !== index)]);

    useEffect(() => {
        fetch('/api/projects?all=true')
            .then((response) => (response.ok ? response.json() : []))
            .then((rows) => setProjects(Array.isArray(rows) ? rows : []))
            .catch(() => setProjects([]));
    }, []);

    // Legal pages are owned by a LegalApp that points at this deployment.
    useEffect(() => {
        if (!isEdit || !initialData?._id) return;
        fetch('/api/legal/apps')
            .then((response) => (response.ok ? response.json() : []))
            .then((apps) => setLegalApp((Array.isArray(apps) ? apps : []).find((app) => app.deploymentId === initialData._id) || null))
            .catch(() => setLegalApp(null));
    }, [isEdit, initialData?._id]);

    // /admin/apps/new?projectId=… arrives here once the project list loads.
    useEffect(() => {
        if (isEdit || !defaultProjectId || projects.length === 0) return;
        applyProject(defaultProjectId);
    }, [isEdit, defaultProjectId, projects]);

    /**
     * Link a project. On a new app, empty fields are pre-filled from the
     * project so publishing an existing project as an app is one click; the
     * matching name also gives /apps/<slug> the same slug as /projects/<slug>.
     */
    const applyProject = (projectId) => {
        const project = projects.find((item) => item._id === projectId);
        setFormData((previous) => {
            const next = { ...previous, projectId };
            if (!project || isEdit) return next;
            return {
                ...next,
                name: previous.name || project.name || '',
                description: previous.description || project.description || '',
                techStack: previous.techStack || (Array.isArray(project.techStack) ? project.techStack.join(', ') : ''),
                image: previous.image || project.image || '',
                blogLink: previous.blogLink || project.blogLink || '',
            };
        });
        if (project && !isEdit) detectFromProject(project, { quiet: true });
    };

    const linkedProject = projects.find((item) => item._id === formData.projectId);
    const [detecting, setDetecting] = useState(false);

    /** Fill platforms from the project: release binaries (linked to the release page), homepage, stack and topics. */
    const detectFromProject = async (project, { quiet = false } = {}) => {
        setDetecting(true);
        let release = null;
        if (project.repoFullName) {
            try {
                const response = await fetch(`/api/github/releases?repo=${encodeURIComponent(project.repoFullName)}`);
                const data = await response.json();
                if (response.ok && data.success) release = data.data;
            } catch (releaseError) {
                console.error('Release lookup failed:', releaseError);
            }
        }
        const detected = detectPlatforms(project, release);
        setPlatforms((list) => mergePlatforms(list, detected));
        setDetecting(false);
        if (quiet) return;
        const names = detected.map((item) => kindOf(item.kind).label).join(', ');
        showNotification(detected.length > 0, detected.length > 0 ? `Detected ${names}` : 'No platforms found in the project or its releases');
    };

    useEffect(() => {
        checkAiConfig();
    }, []);

    const checkAiConfig = async () => {
        try {
            const response = await fetch('/api/admin/ai/config');
            const data = await response.json();
            if (data.success && data.data) {
                setAiEnabled(data.data.enabled);
            }
        } catch (configError) {
            console.error('Failed to fetch AI config:', configError);
        }
    };

    const showNotification = (success, message) => {
        if (success) {
            toast.success(message);
        } else {
            toast.error(message);
        }
    };

    const handleChange = (event) => {
        const { name, value } = event.target;
        setFormData((previous) => ({ ...previous, [name]: value }));
    };

    const handleFileUpload = async (event) => {
        const file = event.target.files[0];
        if (!file) return;

        setUploadingFile(true);
        const uploadData = new FormData();
        uploadData.append('file', file);

        try {
            const response = await fetch('/api/upload', {
                method: 'POST',
                body: uploadData,
            });
            const data = await response.json();

            if (data.success) {
                setFormData((previous) => ({ ...previous, image: data.url }));
                showNotification(true, 'Preview image uploaded');
            } else {
                showNotification(false, data.error || 'Upload failed');
            }
        } catch (uploadError) {
            console.error('Upload error:', uploadError);
            showNotification(false, 'Upload failed');
        } finally {
            setUploadingFile(false);
        }
    };

    const handleAiAction = async (mode) => {
        if (aiGenerating) return;
        setAiGenerating(mode);

        try {
            let apiMode = 'proofread';
            let prompt = '';
            let context = {};

            if (mode === 'name') {
                apiMode = 'suggest_project_name';
                prompt = formData.description;
                context = {
                    appType: primaryLabel,
                    hostingProvider: primary.provider,
                    environment: primary.channel,
                    techStack: formData.techStack,
                };
            } else if (mode === 'description') {
                apiMode = 'refine_project_description';
                prompt = formData.description;
                context = {
                    name: formData.name,
                    appType: primaryLabel,
                    hostingProvider: primary.provider,
                };
            } else if (mode === 'tech') {
                apiMode = 'suggest_tech_stack';
                prompt = `${formData.name}\n${formData.description}`;
                context = {
                    appType: primaryLabel,
                    environment: primary.channel,
                    hostingProvider: primary.provider,
                };
            }

            const response = await fetch('/api/admin/ai/text', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    mode: apiMode,
                    prompt,
                    context,
                }),
            });

            const data = await response.json();

            if (data.success) {
                if (mode === 'name') {
                    const names = String(data.data || '')
                        .split(',')
                        .map((item) => item.trim())
                        .filter(Boolean);
                    if (names.length > 0) {
                        setFormData((previous) => ({ ...previous, name: names[0] }));
                    }
                    showNotification(true, 'App name suggested');
                } else if (mode === 'description') {
                    setFormData((previous) => ({ ...previous, description: data.data }));
                    showNotification(true, 'Description refined');
                } else if (mode === 'tech') {
                    setFormData((previous) => ({ ...previous, techStack: data.data }));
                    showNotification(true, 'Tech stack suggested');
                }
            } else {
                showNotification(false, data.error || 'AI suggestion failed');
            }
        } catch (aiError) {
            console.error('AI Error:', aiError);
            showNotification(false, 'AI suggestion failed');
        } finally {
            setAiGenerating(null);
        }
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        setLoading(true);
        setError('');

        const saved = platforms.map((item) => ({
            kind: item.kind,
            ...(item.kind === 'other' ? { label: item.label.trim() } : {}),
            provider: item.provider.trim(),
            channel: item.channel,
            url: item.url.trim(),
        }));
        // The single columns stay filled from the primary platform for everything that reads them
        // (search, legal pages, agents); hostedUrl prefers a served address over a store listing.
        const served = saved.find((item) => HOSTED_KINDS.has(item.kind) && item.url) || saved.find((item) => item.url);
        const payload = {
            ...formData,
            platforms: saved,
            appType: primaryLabel.trim(),
            hostingProvider: saved[0].provider,
            environment: saved[0].channel,
            techStack: formData.techStack
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean),
            hostedUrl: served?.url || '',
            blogLink: formData.blogLink ? formData.blogLink.trim() : '',
            image: (formData.image || '').trim(),
            projectId: formData.projectId || null,
        };

        try {
            const url = isEdit ? `/api/deployments/${initialData._id}` : '/api/deployments';
            const method = isEdit ? 'PUT' : 'POST';

            const response = await fetch(url, {
                method,
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(payload),
            });

            if (response.ok) {
                showNotification(true, isEdit ? 'App saved' : 'App created');
                setTimeout(() => {
                    router.push('/admin/apps');
                    router.refresh();
                }, 1200);
            } else {
                const data = await response.json();
                setError(data.error || 'Something went wrong');
                showNotification(false, data.error || 'Failed to save app');
            }
        } catch (submitError) {
            console.error('Save app error:', submitError);
            setError('An error occurred while saving the app.');
            showNotification(false, 'An error occurred');
        } finally {
            setLoading(false);
        }
    };

    const statusMeta = getStatusMeta(formData.status);
    const linked = platforms.filter((platform) => isHttpUrl(platform.url));

    return (
        <form onSubmit={handleSubmit} className="adm-prj-split">
            <div className="adm-prj-stack">
                {error && (
                    <div role="alert" className="adm-notice adm-notice-error">
                        {error}
                    </div>
                )}

                <Panel title="App identity">
                    <div className="space-y-4">
                        <fieldset className="adm-field">
                            <legend className="adm-label">Where does it run?</legend>
                            <div className="adm-kind-grid">
                                {APP_KINDS.map((item) => {
                                    const Icon = item.icon;
                                    const checked = platforms.some((platform) => platform.kind === item.value);
                                    return (
                                        <label key={item.value} className="adm-kind">
                                            <input
                                                type="checkbox"
                                                value={item.value}
                                                checked={checked}
                                                disabled={checked && platforms.length === 1}
                                                onChange={() => toggleKind(item)}
                                                className="sr-only"
                                            />
                                            <Icon aria-hidden="true" className="adm-kind-icon" />
                                            <span>{item.label}</span>
                                        </label>
                                    );
                                })}
                            </div>
                            <p className="adm-help">Pick every platform it ships on. Each gets its own link below.</p>
                        </fieldset>

                        <div>
                            <div className="adm-field">
                                <div className="flex min-h-5 items-center justify-between gap-2">
                                    <label htmlFor="app-name" className="adm-label">
                                        App name
                                    </label>
                                    {aiEnabled && (
                                        <button
                                            type="button"
                                            onClick={() => handleAiAction('name')}
                                            disabled={aiGenerating === 'name' || !formData.description}
                                            className="adm-btn adm-btn-quiet -my-2 !px-2 text-xs"
                                        >
                                            {aiGenerating === 'name' ? (
                                                <FaSpinner className="animate-spin" aria-hidden="true" />
                                            ) : (
                                                <FaWandMagicSparkles aria-hidden="true" />
                                            )}
                                            Suggest
                                        </button>
                                    )}
                                </div>
                                <input
                                    id="app-name"
                                    type="text"
                                    name="name"
                                    value={formData.name}
                                    onChange={handleChange}
                                    className="adm-input"
                                    placeholder="Payments API"
                                    required
                                />
                            </div>

                        </div>

                        <div className="adm-field">
                            <div className="flex min-h-5 items-center justify-between gap-2">
                                <label htmlFor="app-description" className="adm-label">
                                    Description
                                </label>
                                {aiEnabled && (
                                    <button
                                        type="button"
                                        onClick={() => handleAiAction('description')}
                                        disabled={aiGenerating === 'description' || !formData.description}
                                        className="adm-btn adm-btn-quiet -my-2 !px-2 text-xs"
                                    >
                                        {aiGenerating === 'description' ? (
                                            <FaSpinner className="animate-spin" aria-hidden="true" />
                                        ) : (
                                            <FaWandMagicSparkles aria-hidden="true" />
                                        )}
                                        Refine
                                    </button>
                                )}
                            </div>
                            <textarea
                                id="app-description"
                                name="description"
                                value={formData.description}
                                onChange={handleChange}
                                rows="5"
                                className="adm-input"
                                placeholder="Explain what this app does and why it exists..."
                                required
                            />
                        </div>
                    </div>
                </Panel>

                <Panel
                    title={platforms.length > 1 ? 'Platforms' : 'Platform'}
                    actions={
                        linkedProject && (
                            <button
                                type="button"
                                onClick={() => detectFromProject(linkedProject)}
                                disabled={detecting}
                                className="adm-btn adm-btn-quiet text-xs"
                                title="Fill platforms and release links from the linked project"
                            >
                                {detecting ? (
                                    <FaSpinner className="animate-spin" aria-hidden="true" />
                                ) : (
                                    <FaWandMagicSparkles aria-hidden="true" />
                                )}
                                Detect from project
                            </button>
                        )
                    }
                >
                    <ul className="space-y-3">
                        {platforms.map((platform, index) => {
                            const kind = kindOf(platform.kind);
                            const Icon = kind.icon;
                            const id = `platform-${platform.kind}`;
                            const channels = kind.channel.options.includes(platform.channel)
                                ? kind.channel.options
                                : [platform.channel, ...kind.channel.options];
                            return (
                                <li key={platform.kind} className="adm-platform">
                                    <div className="adm-platform-head">
                                        <Icon aria-hidden="true" className="adm-kind-icon" />
                                        <span className="font-medium text-[var(--text-bright)]">{kind.label}</span>
                                        {index === 0 ? (
                                            platforms.length > 1 && <Badge tone="info">Primary</Badge>
                                        ) : (
                                            <button type="button" onClick={() => makePrimary(index)} className="adm-btn adm-btn-quiet !px-2 text-xs">
                                                <FaArrowUp aria-hidden="true" /> Make primary
                                            </button>
                                        )}
                                        {platforms.length > 1 && (
                                            <button
                                                type="button"
                                                onClick={() => toggleKind(kind)}
                                                className="adm-icon-btn ml-auto"
                                                aria-label={`Remove ${kind.label}`}
                                                title={`Remove ${kind.label}`}
                                            >
                                                <FaXmark aria-hidden="true" />
                                            </button>
                                        )}
                                    </div>
                                    <div className="grid gap-4 md:grid-cols-2">
                                        {platform.kind === 'other' && (
                                            <Field id={`${id}-label`} label="Type name" help="Shown as the app's type, e.g. Browser extension.">
                                                <input
                                                    id={`${id}-label`}
                                                    type="text"
                                                    value={platform.label}
                                                    onChange={(event) => updatePlatform(index, 'label', event.target.value)}
                                                    className="adm-input"
                                                    placeholder="Browser extension"
                                                    required
                                                />
                                            </Field>
                                        )}
                                        <Field id={`${id}-provider`} label={kind.provider.label}>
                                            <input
                                                id={`${id}-provider`}
                                                type="text"
                                                value={platform.provider}
                                                onChange={(event) => updatePlatform(index, 'provider', event.target.value)}
                                                className="adm-input"
                                                placeholder={kind.provider.placeholder}
                                                required={index === 0}
                                            />
                                        </Field>
                                        <Field id={`${id}-channel`} label={kind.channel.label}>
                                            <select
                                                id={`${id}-channel`}
                                                value={platform.channel}
                                                onChange={(event) => updatePlatform(index, 'channel', event.target.value)}
                                                className="adm-input"
                                            >
                                                {channels.map((option) => (
                                                    <option key={option} value={option}>
                                                        {option}
                                                    </option>
                                                ))}
                                            </select>
                                        </Field>
                                        <Field id={`${id}-url`} label={kind.url.label} help={kind.url.help} className="md:col-span-2">
                                            <input
                                                id={`${id}-url`}
                                                type="url"
                                                value={platform.url}
                                                onChange={(event) => updatePlatform(index, 'url', event.target.value)}
                                                className="adm-input font-mono"
                                                placeholder={kind.url.placeholder}
                                            />
                                        </Field>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </Panel>

                <Panel title="Stack and links">
                    <div className="space-y-4">
                        <div>
                            <div className="adm-field">
                                <div className="flex min-h-5 items-center justify-between gap-2">
                                    <label htmlFor="app-techStack" className="adm-label">
                                        Tech stack
                                    </label>
                                    {aiEnabled && (
                                        <button
                                            type="button"
                                            onClick={() => handleAiAction('tech')}
                                            disabled={aiGenerating === 'tech' || !formData.description}
                                            className="adm-btn adm-btn-quiet -my-2 !px-2 text-xs"
                                        >
                                            {aiGenerating === 'tech' ? (
                                                <FaSpinner className="animate-spin" aria-hidden="true" />
                                            ) : (
                                                <FaWandMagicSparkles aria-hidden="true" />
                                            )}
                                            Suggest
                                        </button>
                                    )}
                                </div>
                                <input
                                    id="app-techStack"
                                    type="text"
                                    name="techStack"
                                    value={formData.techStack}
                                    onChange={handleChange}
                                    className="adm-input font-mono"
                                    placeholder="Next.js, Node.js, PostgreSQL"
                                    required
                                />
                                <p className="adm-help">Comma-separated list of technologies.</p>
                            </div>
                        </div>

                        <BlogLinkInput value={formData.blogLink} onChange={handleChange} />
                    </div>
                </Panel>
            </div>

            <aside className="adm-prj-stack adm-prj-side">
                <Panel
                    title="Publish"
                    actions={<Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>}
                >
                    <div className="space-y-4">
                        <Field label="App status" help={statusMeta.message}>
                            <select
                                name="status"
                                value={formData.status}
                                onChange={handleChange}
                                className="adm-input"
                            >
                                <option value="Live">Live</option>
                                <option value="Maintenance">Maintenance</option>
                                <option value="Private">Private</option>
                                <option value="Archived">Archived</option>
                            </select>
                        </Field>

                        <div className="flex flex-wrap gap-2">
                            <button
                                type="submit"
                                disabled={loading}
                                className="adm-btn adm-btn-primary flex-1"
                            >
                                {loading ? (
                                    <FaSpinner className="animate-spin" aria-hidden="true" />
                                ) : (
                                    <FaFloppyDisk aria-hidden="true" />
                                )}
                                {loading ? 'Saving...' : isEdit ? 'Save changes' : 'Create app'}
                            </button>
                            <button
                                type="button"
                                onClick={() => router.back()}
                                className="adm-btn"
                            >
                                Cancel
                            </button>
                        </div>

                        {(initialData?.slug || linked.length > 0) && (
                            <div className="pt-3 border-t border-[var(--hairline)] flex flex-wrap gap-2">
                                {initialData?.slug && (
                                    <Link
                                        href={`/apps/${initialData.slug}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="adm-btn flex-1"
                                    >
                                        View page <FaArrowUpRightFromSquare aria-hidden="true" className="text-xs" />
                                    </Link>
                                )}
                                {linked.map((platform) => (
                                    <a
                                        key={platform.kind}
                                        href={platform.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="adm-btn flex-1"
                                    >
                                        {linked.length > 1 ? kindOf(platform.kind).label : 'Open link'}{' '}
                                        <FaArrowUpRightFromSquare aria-hidden="true" className="text-xs" />
                                    </a>
                                ))}
                            </div>
                        )}
                    </div>
                </Panel>

                <Panel title="Related links">
                    <div className="space-y-4">
                        <Field
                            id="deployment-project"
                            label="Linked project"
                            help={
                                linkedProject
                                    ? `Cross-links with /projects/${linkedProject.slug || linkedProject._id}.`
                                    : 'Link the portfolio project this app is built from.'
                            }
                        >
                            <select
                                id="deployment-project"
                                value={formData.projectId}
                                onChange={(event) => applyProject(event.target.value)}
                                className="adm-input"
                            >
                                <option value="">Not linked</option>
                                {projects.map((project) => (
                                    <option key={project._id} value={project._id}>
                                        {project.name}
                                    </option>
                                ))}
                            </select>
                        </Field>

                        <div className="pt-3 border-t border-[var(--hairline)] space-y-2">
                            <p className="adm-label flex items-center gap-2">
                                <FaScaleBalanced aria-hidden="true" className="text-[var(--adm-hint)]" />
                                <span>Legal pages</span>
                            </p>
                            {legalApp ? (
                                <div className="space-y-2">
                                    <ul className="space-y-1">
                                        {(legalApp.documents || []).map((doc) => (
                                            <li
                                                key={doc._id}
                                                className="font-mono text-xs text-[var(--text-secondary)] break-all"
                                            >
                                                /{legalApp.slug}/{doc.slug}
                                                {!doc.published && ' (draft)'}
                                            </li>
                                        ))}
                                    </ul>
                                    <Link href={`/admin/legal/${legalApp._id}`} className="adm-btn w-full">
                                        Manage legal pages
                                    </Link>
                                </div>
                            ) : isEdit && initialData?._id ? (
                                <Link
                                    href={`/admin/legal/new?deploymentId=${initialData._id}`}
                                    className="adm-btn w-full"
                                >
                                    <FaPlus aria-hidden="true" /> Add privacy policy or terms
                                </Link>
                            ) : (
                                <p className="adm-help">Save the app first, then attach its legal pages.</p>
                            )}
                        </div>
                    </div>
                </Panel>

                <Panel
                    title="Preview image"
                    actions={
                        <label className="adm-btn cursor-pointer">
                            {uploadingFile ? (
                                <FaSpinner className="animate-spin" aria-hidden="true" />
                            ) : (
                                <FaFileArrowUp aria-hidden="true" />
                            )}
                            <span>{uploadingFile ? 'Uploading...' : 'Upload'}</span>
                            <input
                                type="file"
                                className="sr-only"
                                accept="image/*,.heic,.heif"
                                onChange={handleFileUpload}
                                disabled={uploadingFile}
                            />
                        </label>
                    }
                >
                    <div className="space-y-3">
                        <Field label="Image URL">
                            <input
                                type="text"
                                name="image"
                                value={formData.image}
                                onChange={handleChange}
                                className="adm-input font-mono"
                                placeholder="/uploads/... or https://..."
                            />
                        </Field>
                        <div className="adm-prj-preview">
                            {formData.image ? (
                                <img
                                    src={formData.image}
                                    alt="App cover preview"
                                    loading="lazy"
                                    decoding="async"
                                />
                            ) : (
                                <>
                                    <FaImage aria-hidden="true" className="text-lg" />
                                    <span>No preview image</span>
                                </>
                            )}
                        </div>
                    </div>
                </Panel>
            </aside>

        </form>
    );
}
