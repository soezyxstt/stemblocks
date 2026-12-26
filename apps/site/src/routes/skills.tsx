import "../styles/docs.css";
import "../styles/pages.css";
import skill from "virtual:skill";
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { lazy, Suspense } from "react";
import { Link } from "react-router";
import { head, ON_NPM, REPO } from "../site.ts";
import { Copy } from "@stemblocks/studio/ui/copy";
import { CodeBlock, snippet } from "../ui/code.tsx";

const SkillDemo = lazy(() => import("../ui/skill-demo.tsx").then((m) => ({ default: m.SkillDemo })));

export const meta = () => head("/skills", "Agent skill", "Teach Claude Code, Codex, Cursor and other coding agents to write physics models that are right, and to look at them before they say so.");

const TOOL = snippet("sh", `npx skills add soezyxstt/stemblocks`);
const AGENTS = [
  { name: "Claude Code", folder: ".claude/skills", call: <>Call it with <code>/stemblocks</code>, or describe the task and let Claude find it.</>, code: snippet("sh", `git clone https://github.com/soezyxstt/stemblocks
mkdir -p .claude/skills
cp -r stemblocks/skills/stemblocks .claude/skills/`) },
  { name: "Codex", folder: ".agents/skills", call: <>Call it with <code>$stemblocks</code>, or describe the task.</>, code: snippet("sh", `git clone https://github.com/soezyxstt/stemblocks
mkdir -p .agents/skills
cp -r stemblocks/skills/stemblocks .agents/skills/`) },
  { name: "Cursor", folder: ".cursor/skills", call: <>Call it with <code>/stemblocks</code> in the chat, or describe the task.</>, code: snippet("sh", `git clone https://github.com/soezyxstt/stemblocks
mkdir -p .cursor/skills
cp -r stemblocks/skills/stemblocks .cursor/skills/`) },
  { name: "Others", folder: "", call: <>Any agent that reads files can use it. It is one Markdown file, so a link in your instructions is enough.</>, code: snippet("md", `Before you write or edit a StemBlocks document, read
https://raw.githubusercontent.com/soezyxstt/stemblocks/main/skills/stemblocks/SKILL.md`) },
];
/** What the skill makes an agent do. Each has its reason, since an agent without it does the opposite. */
const TEACHES = [
  ["Start from the wrong idea", "First it writes down what the student gets wrong today. The block then shows that, and not only the topic."],
  ["Physics before pictures", "It writes the model and its laws, and runs the check until they hold. Only then does it draw."],
  ["Look at the result", "It renders every view and every step of the story, and reads the pictures. A block can pass the check and still be hard to see."],
  ["Ask before it shows", "The story lets the student predict, then runs the model. Each answer explains why somebody would choose it."],
  ["Change only what changes", "It sends an edit of a few lines, not the whole document again."],
  ["Take numbers from the model", "It calculates with the equations of the block. It does not guess."],
];
export default function Skills() {
  const lines = skill.trim().split("\n");
  return (
    <main id="main" className="page skills" tabIndex={-1}>
      <div className="skills-hero">
        <div className="page-head">
          <h1>Agent skill</h1>
          <p>Agents write JSON well. They are less good at physics that holds and pictures that can be read. This skill teaches them how to work: {lines.length} lines that they read when they need them.</p>
        </div>
        <Suspense fallback={<div className="skill-demo skill-demo-wait" />}><SkillDemo /></Suspense>
      </div>
      <section className="pair skills-install" aria-labelledby="get">
        <div>
          <h2 id="get">Install it</h2>
          <p>The <a href="https://github.com/vercel-labs/skills">skills</a> tool finds your agent and puts the files in the right folder.</p>
        </div>
        <div className="stack">
          <CodeBlock code={TOOL} />
          <p>Or copy it yourself, in the folder of your project:</p>
          <Tabs defaultValue="Claude Code" className="tab-group">
            <TabsList className="tabs" aria-label="Your agent">{AGENTS.map((a) => <TabsTab key={a.name} value={a.name}>{a.name}</TabsTab>)}<TabsIndicator /></TabsList>
            <div className="way">{AGENTS.map((a) => <TabsPanel key={a.name} value={a.name} keepMounted><CodeBlock file={a.folder ? "Terminal" : "AGENTS.md"} code={a.code} wrap={!a.folder} /><p>{a.call}</p></TabsPanel>)}</div>
          </Tabs>
          {!ON_NPM && <p className="soon">The skill checks and draws with the command line, which is not on npm yet. Until then, tell the agent where your clone of the repository is. <Link to="/docs/agents/skills" viewTransition>How to do that</Link></p>}
        </div>
      </section>
      <section className="pair" aria-labelledby="teaches">
        <h2 id="teaches">What it teaches</h2>
        <dl className="teaches">{TEACHES.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
      </section>
      <section className="source" aria-labelledby="text">
        <div>
          <h2 id="text">The text itself</h2>
          <p>Read it before you install it. It is instructions only, without scripts.</p>
          <p><a href={`${REPO}/blob/main/skills/stemblocks/SKILL.md`}>Read it on GitHub</a></p>
          <p className="off"><Copy text={skill}>Copy the skill</Copy></p>
        </div>
        <CodeBlock file="SKILL.md" lang="md" code={skill.trim()} lines={36} wrap />
      </section>
      <p className="after">An assistant on your own page needs no skill. It gets <Link to="/docs/agents/page-tools" viewTransition>four tools</Link>. Without a terminal, use the <Link to="/docs/agents/mcp" viewTransition>MCP server</Link>.</p>
    </main>
  );
}
