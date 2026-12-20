import { ArrowUpRight } from "lucide-react";
import { Helmet } from "react-helmet-async";
import { Link } from "react-router-dom";

import { siteHome } from "@/config/config";
import { getNoteBySlug } from "@/lib/notes";

export default function Projects() {
  return (
    <main className="min-h-screen bg-[#070a12] text-slate-100">
      <Helmet>
        <title>项目 · {siteHome.title}</title>
        <meta name="description" content="个人网站、阅读写作工具和时序数据分析项目的开发记录。" />
        <link rel="canonical" href="https://yanxiao.me/projects/" />
      </Helmet>
      <div className="mx-auto max-w-4xl px-6 pt-16 pb-24 sm:px-8">
        <p className="font-mono text-xs tracking-[0.18em] text-cyan-300">PROJECTS</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">项目</h1>
        <p className="mt-5 mb-12 text-sm leading-7 text-slate-400">
          这些工具从我日常遇到的小问题开始。这里收录开发过程和实验笔记，私人数据留在登录之后。
        </p>
        {siteHome.projects.map(({ name, tools, story, slug }) => {
          const note = getNoteBySlug(slug);
          return (
            <section key={name} className="grid gap-4 border-t border-white/10 py-8 sm:grid-cols-[2fr_3fr] sm:gap-8">
              <div>
                <h2 className="text-xl font-medium">{name}</h2>
                <p className="mt-2 font-mono text-xs leading-6 text-slate-400">{tools}</p>
              </div>
              <div>
                <p className="text-sm leading-7 text-slate-300">{story}</p>
                {note && (
                  <Link className="mt-4 inline-flex items-center gap-2 text-sm leading-6 text-cyan-200 hover:underline" to={`/notes/${note.slug}`}>
                    {note.title}
                    <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
                  </Link>
                )}
              </div>
            </section>
          );
        })}
        <Link to="/timeline" className="inline-flex items-center gap-2 text-sm text-cyan-200 hover:underline">
          查看网站时间轴 <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </main>
  );
}
