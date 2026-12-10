"use client";
/**
 * Fires a single `entity_view` event when a detail page mounts. Render it from
 * a server component (e.g. blog/project/app/gallery detail) with the entity's
 * identifiers. Renders nothing.
 */
import { useEffect, useRef } from 'react';
import { trackEntityView } from '@/lib/track';

export default function TrackView({ entityType, entityId, entitySlug }) {
    // The last entity recorded: client-side navigation between two items of one kind keeps this component mounted.
    const fired = useRef(null);

    useEffect(() => {
        const key = `${entityType}:${entityId}`;
        if (fired.current === key || !entityType || !entityId) return;
        fired.current = key;
        trackEntityView({ entityType, entityId, entitySlug });
    }, [entityType, entityId, entitySlug]);

    return null;
}
