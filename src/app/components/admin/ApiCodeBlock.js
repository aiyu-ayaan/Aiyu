"use client";

import { useState } from 'react';
import { FaCopy } from 'react-icons/fa6';
import { PrismLight as SyntaxHighlighter } from 'react-syntax-highlighter';
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash';
import http from 'react-syntax-highlighter/dist/esm/languages/prism/http';
import javascript from 'react-syntax-highlighter/dist/esm/languages/prism/javascript';
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { Badge } from './ui';

SyntaxHighlighter.registerLanguage('javascript', javascript);
SyntaxHighlighter.registerLanguage('js', javascript);
SyntaxHighlighter.registerLanguage('bash', bash);
SyntaxHighlighter.registerLanguage('sh', bash);
SyntaxHighlighter.registerLanguage('http', http);
SyntaxHighlighter.registerLanguage('json', json);

const CODE_BLOCK_CUSTOM_STYLE = {
    margin: 0,
    padding: '0.875rem 1rem',
    background: '#1e1e1e',
    fontSize: '0.8125rem',
    lineHeight: 1.6,
    fontFamily: 'var(--adm-mono)',
};

const CODE_TAG_PROPS = {
    style: {
        fontFamily: 'var(--adm-mono)',
        background: 'transparent',
    },
};

export default function ApiCodeBlock({ code, language = 'text' }) {
    const [copied, setCopied] = useState(false);
    const rawCode = String(code || '');
    const normalizedLanguage = String(language || 'text').toLowerCase();

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(rawCode);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
        } catch (error) {
            console.error('Failed to copy code', error);
        }
    };

    return (
        <div
            className="overflow-hidden rounded-[10px] border border-[var(--hairline)] bg-[#1e1e1e]"
            data-code-lang={normalizedLanguage}
        >
            <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#252526] px-3 py-1.5">
                <Badge>{language}</Badge>
                <button
                    type="button"
                    onClick={handleCopy}
                    className="adm-btn adm-btn-quiet !min-h-7 !px-2.5 !py-1 !text-xs text-[#d4d4d4] hover:text-white"
                >
                    <FaCopy aria-hidden="true" /> {copied ? 'Copied' : 'Copy'}
                </button>
            </div>
            <SyntaxHighlighter
                language={normalizedLanguage}
                style={vscDarkPlus}
                wrapLongLines
                customStyle={CODE_BLOCK_CUSTOM_STYLE}
                codeTagProps={CODE_TAG_PROPS}
            >
                {rawCode}
            </SyntaxHighlighter>
        </div>
    );
}
