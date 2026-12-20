import * as Dialog from "@radix-ui/react-dialog";
import { useState, type JSX } from "react";
import { ArrowRight, ArrowUpRight, Feather, Play, Sparkle, X } from "lucide-react";
import { Helmet } from "react-helmet-async";
import { Link, useOutletContext } from "react-router-dom";

import PublishingVideo from "@/components/common/PublishingVideo";
import { siteHome } from "@/config/config";
import {
  selectHomeContent,
  type HomeContent,
} from "@/lib/homeContent";
import "./Home.css";

// Two twisting families of Bézier curves share a vanishing point at the fold.
const strands = Array.from({ length: 86 }, (_, i) => {
  const t = i / 85;
  const bend = Math.sin(t * Math.PI);
  return (
    <path key={i} d={`M ${-30 + t * 200} 460
      C ${160 + t * 100} ${-50 + t * 560}, ${300 + t * 80} ${595 - t * 580}, ${464 - t * 26 + bend * 67} ${186 + t * 85}
      S ${470 + t * 100} ${-40 + t * 240}, 875 ${-105 + t * 210}`} />
  );
});

function Masthead() {
  return (
    <section className="journal-intro" aria-label="介绍">
      <div>
        <h1>{siteHome.greeting}</h1>
        <p>{siteHome.interests}</p>
        <div className="journal-intro-links">
          <Link to="/about">关于我 <ArrowUpRight size={16} /></Link>
          <Link to="/now">最近在做 <ArrowRight size={16} /></Link>
        </div>
      </div>
      <svg viewBox="0 0 800 400" preserveAspectRatio="none" aria-hidden="true" fill="none" stroke="currentColor">
        <g strokeWidth="1.05" opacity=".83">{strands}</g>
        <g strokeWidth=".7" opacity=".44" transform="translate(135 -58) rotate(11 400 200)">{strands}</g>
      </svg>
    </section>
  );
}

function Featured({ item }: { item: HomeContent }) {
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const image = item.media.find(
    (media) => media.kind === "image" && !failedImages.includes(media.url),
  );
  const video = item.media.find((media) => media.kind === "video");
  if (image)
    return (
      <Link
        className="home-feature home-feature-image"
        to={item.href}
        data-home-feature="image"
      >
        <img
          src={image.url}
          alt={image.alt}
          fetchPriority="high"
          decoding="async"
          onError={() => setFailedImages((current) => [...current, image.url])}
        />
        <div className="home-feature-shade" aria-hidden="true" />
        <div className="home-feature-copy">
          <span className="home-eyebrow">{item.category} · <time dateTime={item.date}>{item.date.slice(0, 10)}</time></span>
          <h3>{item.title}</h3>
          <div className="home-feature-bottom">
            <p>{item.summary}</p>
            <span>
              {video ? <Play size={15} aria-hidden="true" /> : null}
              {video ? "观看记录" : "查看记录"}
              <ArrowUpRight size={18} aria-hidden="true" />
            </span>
          </div>
        </div>
      </Link>
    );
  return (
    <section
      className="home-feature home-feature-text"
      data-home-feature={video ? "video" : "text"}
    >
      <div className="home-feature-copy">
        <span className="home-eyebrow">{item.category} · <time dateTime={item.date}>{item.date.slice(0, 10)}</time></span>
        <h3>
          <Link to={item.href}>{item.title}</Link>
        </h3>
        {item.summary && <p className="home-feature-summary">{item.summary}</p>}
        <div className="home-feature-actions">
          {video && (
            <Dialog.Root>
              <Dialog.Trigger asChild>
                <button className="home-watch-button" type="button">
                  <Play size={16} aria-hidden="true" />
                  播放视频
                </button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="home-search-overlay" />
                <Dialog.Content className="home-video-dialog">
                  <Dialog.Title>{item.title}</Dialog.Title>
                  <Dialog.Description className="home-sr-only">
                    使用播放器控制播放、声音及全屏。
                  </Dialog.Description>
                  <Dialog.Close asChild>
                    <button
                      className="home-icon-button home-video-close"
                      aria-label="关闭视频"
                    >
                      <X size={20} />
                    </button>
                  </Dialog.Close>
                  <PublishingVideo src={video.url} name={item.title} />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          )}
          <Link className="home-read-link" to={item.href}>
            {video ? "查看完整记录" : "阅读全文"}
            <ArrowUpRight size={17} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}

function NoteLink({ item, index }: { item: HomeContent; index: number }) {
  return (
    <Link to={item.href} className="journal-note" data-home-selected>
      <span className="journal-number">{String(index + 1).padStart(2, "0")}</span>
      <h3>{item.title}</h3>
      <span className="journal-date"><time dateTime={item.date}>{item.date.slice(0, 10).replaceAll("-", ".")}</time> · {item.category}</span>
      <ArrowUpRight size={17} aria-hidden="true" />
    </Link>
  );
}

function SectionTitle({ title, to, label }: { title: string; to: string; label: string }) {
  return (
    <div className="journal-heading">
      <h2>{title}</h2>
      <Link to={to}>{label} <ArrowRight size={16} aria-hidden="true" /></Link>
    </div>
  );
}

export default function Home(): JSX.Element {
  const { items, homeContentReady } = useOutletContext<{
    items: HomeContent[];
    homeContentReady: boolean;
  }>();
  const { featured, selected } = selectHomeContent(
    items,
    siteHome.featuredHref,
    siteHome.selectionLimit,
  );
  const showFeature = featured && (featured.media.length > 0 || featured.href === siteHome.featuredHref);
  const latest = featured && !showFeature ? [featured, ...selected] : selected;
  const photos = items.flatMap((item) => {
    const image = item.media.find((asset) => asset.kind === "image");
    return image && item.category === "影像碎片" && item !== featured ? [{ item, image }] : [];
  }).slice(0, 6);
  return (
    <>
      <Helmet>
        <title>{siteHome.title}</title>
        <meta name="description" content={siteHome.description} />
        <link href="https://yanxiao.me/" rel="canonical" />
        <meta property="og:title" content={siteHome.title} />
        <meta property="og:description" content={siteHome.description} />
        <meta property="og:url" content="https://yanxiao.me/" />
        <meta property="og:type" content="website" />
      </Helmet>
      <div className="home-page">
        <div className="home-shell">
          <main className="home-main">
            <Masthead />
            <section className="journal-section">
              <SectionTitle title="最新笔记" to="/notes" label="全部笔记" />
              {!homeContentReady ? (
                <div className="journal-grid journal-loading" role="status" aria-label="正在加载最新笔记">
                  {Array.from({ length: 3 }, (_, index) => <div key={index} />)}
                </div>
              ) : (
                <>
                  {showFeature && <Featured key={featured.key} item={featured} />}
                  <div className="journal-grid">
                    {latest.slice(0, 3).map((item, index) => <NoteLink key={item.key} item={item} index={index} />)}
                  </div>
                  {latest.slice(3).map((item, i) => <NoteLink key={item.key} item={item} index={i + 3} />)}
                </>
              )}
            </section>
            <section className="journal-section">
              <SectionTitle title="项目" to="/projects" label="全部项目" />
              <div className="journal-pair">
                {siteHome.projects.filter((project) => project.showcase).map((project) => (
                  <Link key={project.slug} to={`/notes/${project.slug}`} aria-label={`阅读${project.name}的开发笔记`}>
                    <span className="journal-icon" aria-hidden="true">{project.showcase === "editor" ? <Feather /> : <Sparkle fill="currentColor" />}</span>
                    <div><h3>{project.name}</h3><p>{project.tools}</p></div>
                    <ArrowUpRight size={18} aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </section>
            {photos.length > 0 && (
              <section className="journal-section">
                <SectionTitle title="生活碎片" to="/fragments" label="全部碎片" />
                <div className="journal-strip">
                  {photos.map(({ item, image }) => (
                    <Link key={item.key} to={item.href}>
                      <img src={image.url} loading="lazy" alt={image.alt} onError={(event) => { event.currentTarget.hidden = true; }} />
                      {item.title}
                    </Link>
                  ))}
                </div>
              </section>
            )}
            <section className="journal-section">
              <SectionTitle title="最近在做" to="/now" label={siteHome.now.date} />
              <div className="journal-grid">
                {siteHome.now.topics.map((topic) => (
                  <div key={topic.title}><h3>{topic.title}</h3><p>{topic.description}</p></div>
                ))}
              </div>
            </section>
          </main>
        </div>
      </div>
    </>
  );
}
