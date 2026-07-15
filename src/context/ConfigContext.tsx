'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import defaultConfigFile from '../data/config.json';
import { SiteConfig } from '@/types/configTypes';

export const CONFIG_MESSAGE_TYPE = 'WEBONAI_CONFIG_UPDATE';
export const SELECT_ELEMENT_MESSAGE_TYPE = 'WEBONAI_SELECT_ELEMENT';
export const SET_MODE_MESSAGE_TYPE = 'WEBONAI_SET_MODE';

declare module 'react' {
  interface StyleHTMLAttributes<T> extends React.HTMLAttributes<T> {
    jsx?: boolean;
    global?: boolean;
  }
}

const DEFAULT_CONFIG = defaultConfigFile as unknown as SiteConfig;
const DEFAULT_TEMPLATE_KEY = 'default';
const TEMPLATE_QUERY_PARAM = 'template';
const CONFIG_QUERY_PARAM = 'config';
const TEMPLATE_STORAGE_KEY = 'webonai_template';
const CONFIG_STORAGE_KEY = 'webonai_config_override';
const LOG_PREFIX = '[WEBONAI_CONFIG]';

function isDebugEnabled(): boolean {
  if (typeof window === 'undefined') {
    return process.env.NEXT_PUBLIC_WEBONAI_DEBUG === '1';
  }

  const queryDebug = new URLSearchParams(window.location.search).get('debugConfig');
  return process.env.NEXT_PUBLIC_WEBONAI_DEBUG === '1' || queryDebug === '1';
}

function logConfig(event: string, details?: unknown) {
  if (!isDebugEnabled()) return;
  if (details === undefined) {
    console.info(`${LOG_PREFIX} ${event}`);
    return;
  }
  console.info(`${LOG_PREFIX} ${event}`, details);
}

function sanitizeTemplateKey(value?: string | null): string | null {
  if (!value) return null;
  const key = value.trim().toLowerCase();
  return /^[a-z0-9-]+$/.test(key) ? key : null;
}

function getRequestedTemplateKey(): string {
  if (typeof window === 'undefined') {
    const envTemplate = process.env.NEXT_PUBLIC_SITE_TEMPLATE || process.env.NEXT_PUBLIC_SITE_CONFIG;
    return sanitizeTemplateKey(envTemplate) || DEFAULT_TEMPLATE_KEY;
  }

  const params = new URLSearchParams(window.location.search);
  const queryValue = params.get(TEMPLATE_QUERY_PARAM);
  const storageValue = window.localStorage.getItem(TEMPLATE_STORAGE_KEY);
  const envValue = process.env.NEXT_PUBLIC_SITE_TEMPLATE || process.env.NEXT_PUBLIC_SITE_CONFIG;
  const windowValue = sanitizeTemplateKey((window as any).__WEBONAI_TEMPLATE_KEY);

  const templateKey = (
    sanitizeTemplateKey(queryValue) ||
    sanitizeTemplateKey(storageValue) ||
    windowValue ||
    sanitizeTemplateKey(envValue) ||
    DEFAULT_TEMPLATE_KEY
  );

  logConfig('template-key-resolved', {
    templateKey,
    fromQuery: sanitizeTemplateKey(queryValue),
    fromStorage: sanitizeTemplateKey(storageValue),
    fromWindow: windowValue,
    fromEnv: sanitizeTemplateKey(envValue),
  });

  return templateKey;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function deepMerge<T>(base: T, override: unknown): T {
  if (!isObject(base) || !isObject(override)) {
    return (override as T) ?? base;
  }

  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const baseValue = (base as Record<string, unknown>)[key];

    if (Array.isArray(value)) {
      result[key] = value;
      continue;
    }

    if (isObject(baseValue) && isObject(value)) {
      result[key] = deepMerge(baseValue, value);
      continue;
    }

    result[key] = value;
  }

  return result as T;
}

function postToPostGridItem(post: any): Record<string, unknown> {
  return {
    image: post.image,
    alt: post.title,
    category: post.category,
    date: post.date,
    title: post.title,
    excerpt: post.excerpt,
    author: typeof post.author === 'string' ? post.author : post.author?.name,
    href: post.href,
    readMore: 'Read article',
  };
}

/** Recursively replaces any postGrid block's postItems with real posts (including nested group/split/heroOverlay blocks). */
function injectPostsIntoBlocks(blocks: any[], initialPosts: any[]): any[] {
  return blocks.map((block) => {
    if (!block || typeof block !== 'object') return block;
    if (block.type === 'postGrid') {
      return { ...block, postItems: initialPosts.map(postToPostGridItem) };
    }
    const next = { ...block };
    if (Array.isArray(block.blocks)) next.blocks = injectPostsIntoBlocks(block.blocks, initialPosts);
    if (Array.isArray(block.leftBlocks)) next.leftBlocks = injectPostsIntoBlocks(block.leftBlocks, initialPosts);
    if (Array.isArray(block.rightBlocks)) next.rightBlocks = injectPostsIntoBlocks(block.rightBlocks, initialPosts);
    return next;
  });
}

/**
 * Real blog posts (from content/posts/posts.json, read at build time in
 * layout.tsx) always win over whatever's baked into the config — both for
 * the legacy flat `sections.blog.posts` shape (old Blog.tsx component) and
 * for any `postGrid` block inside the composed `layout.sections[].data.blocks`
 * schema every current template except one actually uses. Without the
 * second half of this, a postGrid block's `postItems` are permanently
 * whatever static demo content the template/AI wrote — never the site's
 * actual posts.
 */
function withInitialPosts(config: SiteConfig, initialPosts?: any[]): SiteConfig {
  if (!initialPosts || initialPosts.length === 0) return config;

  const blogSection = config?.sections?.blog ?? {};
  let next: SiteConfig = {
    ...config,
    sections: {
      ...config.sections,
      blog: {
        ...(blogSection as Record<string, unknown>),
        posts: initialPosts,
      },
    },
  };

  const layout = (next as any)?.layout;
  if (layout && Array.isArray(layout.sections)) {
    const sections = layout.sections.map((section: any) => {
      const blocks = section?.data?.blocks;
      if (!Array.isArray(blocks)) return section;
      return { ...section, data: { ...section.data, blocks: injectPostsIntoBlocks(blocks, initialPosts) } };
    });
    next = { ...next, layout: { ...layout, sections } } as SiteConfig;
  }

  return next;
}

async function loadTemplateConfig(templateKey: string): Promise<SiteConfig> {
  if (templateKey === DEFAULT_TEMPLATE_KEY) {
    logConfig('template-load-skip-default', { templateKey });
    return DEFAULT_CONFIG;
  }

  try {
    logConfig('template-load-start', { templateKey, path: `/templates/${templateKey}.json` });
    const response = await fetch(`/templates/${templateKey}.json`, { cache: 'no-store' });
    if (!response.ok) {
      logConfig('template-load-fallback-default', { templateKey, status: response.status });
      return DEFAULT_CONFIG;
    }

    const override = (await response.json()) as Record<string, unknown>;
    logConfig('template-load-success', { templateKey });
    return deepMerge(DEFAULT_CONFIG, override);
  } catch (error) {
    logConfig('template-load-error-fallback-default', {
      templateKey,
      error: error instanceof Error ? error.message : String(error),
    });
    return DEFAULT_CONFIG;
  }
}

function parseConfigJson(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw);
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function decodeBase64Config(value: string): string | null {
  try {
    if (typeof window === 'undefined') {
      return Buffer.from(value, 'base64').toString('utf8');
    }
    return atob(value);
  } catch {
    return null;
  }
}

function getRuntimeConfigOverride(): Record<string, unknown> | null {
  if (typeof window === 'undefined') {
    const envJson = process.env.NEXT_PUBLIC_SITE_CONFIG_JSON;
    if (envJson) return parseConfigJson(envJson);

    const envB64 = process.env.NEXT_PUBLIC_SITE_CONFIG_B64;
    if (envB64) {
      const decoded = decodeBase64Config(envB64);
      if (decoded) return parseConfigJson(decoded);
    }

    return null;
  }

  const params = new URLSearchParams(window.location.search);
  const queryConfig = params.get(CONFIG_QUERY_PARAM);
  if (queryConfig) {
    const decoded = decodeBase64Config(queryConfig) || queryConfig;
    const parsed = parseConfigJson(decoded);
    if (parsed) {
      logConfig('config-override-from-query', { key: CONFIG_QUERY_PARAM });
      return parsed;
    }
  }

  const storageConfig = window.localStorage.getItem(CONFIG_STORAGE_KEY);
  if (storageConfig) {
    const parsed = parseConfigJson(storageConfig);
    if (parsed) {
      logConfig('config-override-from-storage', { key: CONFIG_STORAGE_KEY });
      return parsed;
    }
  }

  const windowOverride = (window as any).__WEBONAI_CONFIG_OVERRIDE;
  if (isObject(windowOverride)) {
    logConfig('config-override-from-window', {});
    return windowOverride;
  }

  return null;
}

const initialConfig: SiteConfig = DEFAULT_CONFIG;
const ConfigContext = createContext<SiteConfig>(initialConfig);

export function ConfigProvider({ children, initialPosts }: { children: React.ReactNode; initialPosts?: any[] }) {
  const [config, setConfig] = useState<SiteConfig>(() => withInitialPosts(DEFAULT_CONFIG, initialPosts));

  const [isEditMode, setIsEditMode] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      const templateKey = getRequestedTemplateKey();
      const loadedConfig = await loadTemplateConfig(templateKey);
      const runtimeOverride = getRuntimeConfigOverride();
      const finalConfig = runtimeOverride ? deepMerge(loadedConfig, runtimeOverride) : loadedConfig;

      logConfig('config-apply', {
        templateKey,
        hasRuntimeOverride: !!runtimeOverride,
      });

      if (!cancelled) {
        setConfig(withInitialPosts(finalConfig, initialPosts));
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [initialPosts]);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      // Config update
      if (event.data?.type === CONFIG_MESSAGE_TYPE && event.data?.payload && Object.keys(event.data.payload).length > 0) {
        logConfig('config-update-message', {
          source: 'postMessage',
          type: event.data?.type,
          keys: Object.keys(event.data.payload || {}).slice(0, 10),
        });
        setConfig(event.data.payload as SiteConfig);
      }
      
      // Edit mode toggle from visual editor
      if (event.data?.type === SET_MODE_MESSAGE_TYPE) {
        logConfig('edit-mode-message', { mode: event.data.mode });
        setIsEditMode(event.data.mode === 'edit');
      }
    };

    window.addEventListener('message', handler);
    
    // Auto-detect if we're in iframe
    const inIframe = window.self !== window.top;
    setIsEditMode(inIframe);
    
    // Send ready signal to parent
    if (inIframe) {
      window.parent.postMessage({ type: 'WEBONAI_READY' }, '*');
    }
    
    return () => window.removeEventListener('message', handler);
  }, []);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      // Only intercept in edit mode
      if (!isEditMode) return;
      
      const target = (e.target as HTMLElement).closest('[data-path]');
      
      if (target) {
        e.preventDefault();
        e.stopPropagation();

        const path = target.getAttribute('data-path');
        const type = target.getAttribute('data-type');
        const rect = target.getBoundingClientRect();

        window.parent.postMessage({
          type: SELECT_ELEMENT_MESSAGE_TYPE,
          path,
          dataType: type,
          rect: {
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            bottom: rect.bottom
          }
        }, '*');

        // Clear previous selection
        document.querySelectorAll('[data-editing="true"]').forEach((el) => {
           el.removeAttribute('data-editing');
        });
        target.setAttribute('data-editing', 'true');
      }
    };

    window.addEventListener('click', handleClick, true);
    return () => window.removeEventListener('click', handleClick, true);
  }, [isEditMode]);

  return (
    <ConfigContext.Provider value={config}>
      {children}
      {isEditMode && (
        <style jsx global>{`
          [data-path] {
            cursor: pointer;
            position: relative;
            transition: outline 0.15s ease;
          }
          [data-path]:hover {
            outline: 2px dashed rgba(59, 130, 246, 0.5);
            outline-offset: 2px;
          }
          [data-editing="true"] {
            outline: 2px solid rgb(59, 130, 246) !important;
            outline-offset: 2px;
          }
        `}</style>
      )}
    </ConfigContext.Provider>
  );
}

export const useConfig = (): SiteConfig => useContext(ConfigContext);
