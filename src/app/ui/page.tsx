"use client";

import AIAttachment from "@/components/kokonutui/ai-attachment";
import AIChat from "@/components/kokonutui/ai-chat";
import AIComposer from "@/components/kokonutui/ai-composer";
import AIInputSearch from "@/components/kokonutui/ai-input-search";
import AILoadingState from "@/components/kokonutui/ai-loading";
import AIPlan from "@/components/kokonutui/ai-plan";
import AIPrompt from "@/components/kokonutui/ai-prompt";
import AIReasoning from "@/components/kokonutui/ai-reasoning";
import AITextLoading from "@/components/kokonutui/ai-text-loading";
import AITodo from "@/components/kokonutui/ai-todo";
import AIToolCalls from "@/components/kokonutui/ai-tool-calls";

/**
 * Live gallery of the Kokonut UI registry components, installed with
 * `npx shadcn@latest add https://kokonutui.com/r/<name>.json` and recoloured
 * onto Folio's tokens (see the shadcn compatibility block in globals.css).
 * Every card below is the real component with its demo data, so what you see
 * is what you get when you drop it into a page.
 */
function Section({
  id,
  title,
  blurb,
  snippet,
  children,
}: {
  id: string;
  title: string;
  blurb: string;
  snippet: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-20 border-t border-stroke py-10 first:border-0">
      <h2 className="text-[1.0625rem] font-medium text-ink-900">{title}</h2>
      <p className="mt-1 max-w-xl text-[0.875rem] leading-relaxed text-ink-600">{blurb}</p>
      <div className="mt-4 rounded-2xl border border-stroke bg-ink-050 p-4">{children}</div>
      <details className="group mt-3">
        <summary className="cursor-pointer text-[0.8125rem] text-ink-600 hover:text-ink-900">
          Usage
        </summary>
        <pre className="mt-2 overflow-x-auto rounded-xl border border-stroke bg-ink-000 p-3 text-[0.75rem] leading-relaxed text-ink-700">
          <code>{snippet}</code>
        </pre>
      </details>
    </section>
  );
}

export default function UiGallery() {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-12">
      <h1 className="text-2xl font-medium tracking-tight text-ink-900">Kokonut UI</h1>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-600">
        Eleven registry components, installed into{" "}
        <code className="rounded bg-ink-150 px-1 py-0.5 text-[0.8125rem]">src/components/kokonutui</code>{" "}
        and recoloured onto Folio&rsquo;s ink ramp. They take Folio&rsquo;s light and dark
        themes without a second set of classes.
      </p>

      <Section
        id="ai-composer"
        title="AI Composer"
        blurb="A chat composer that shows what the model will read. Type @ to pull in files, docs and pages as tokens, and watch each one get read when you send."
        snippet={`import AIComposer from "@/components/kokonutui/ai-composer";

<AIComposer
  sources={files}              // what @ can pull in
  models={models}              // [{ id, name, ... }]
  defaultValue=""
  onSubmit={(text, attachments) => send(text, attachments)}
  status={status}              // "idle" | "streaming" | ...
  onStop={stop}
/>`}
      >
        <AIComposer />
      </Section>

      <Section
        id="ai-chat"
        title="AI Chat"
        blurb="A thread that keeps your place: your message moves to the top, the reply streams into the space below it, and every reply has Copy, rating and Retry."
        snippet={`import AIChat from "@/components/kokonutui/ai-chat";

<AIChat
  messages={messages.map((m) => ({ id: m.id, role: m.role, text: m.content }))}
  status={status}              // the AI SDK's status, passed straight in
  onSend={(text) => send(text)}
  onStop={stop}
  onRetry={(id) => regenerate(id)}
  onFeedback={(id, vote) => record(id, vote)}
/>`}
      >
        <AIChat />
      </Section>

      <Section
        id="ai-reasoning"
        title="AI Reasoning"
        blurb="The model's thinking as it streams: a chain of thoughts, searches and reads. The live step is lit, then the chain folds into 'Thought for 12s'."
        snippet={`import AIReasoning from "@/components/kokonutui/ai-reasoning";

<AIReasoning
  steps={reasoningSteps}       // [{ id, kind: "thought" | "search" | "read", text }]
  streaming={streaming}
  seconds={elapsed}
  answer={answer}
/>`}
      >
        <AIReasoning />
      </Section>

      <Section
        id="ai-plan"
        title="AI Plan"
        blurb="The steps an agent plans to take, written in as it drafts them. The rail fills to the running step, each finished step draws its check, and the plan folds once it is done."
        snippet={`import AIPlan from "@/components/kokonutui/ai-plan";

<AIPlan
  title="Plan"
  drafting={drafting}
  steps={[
    { id: "1", title: "Read the worksheet", status: "done" },
    { id: "2", title: "Solve each equation", status: "running", detail: "Question 3" },
    { id: "3", title: "Check the answers", status: "pending" },
  ]}
/>`}
      >
        <AIPlan />
      </Section>

      <Section
        id="ai-todo"
        title="AI Todo"
        blurb="The agent's to-do list, split into what is left and what is done. A finished task draws its check and strike, then slides down into Done."
        snippet={`import AITodo from "@/components/kokonutui/ai-todo";

<AITodo
  title="To-dos"
  todos={[
    { id: "1", content: "Write the outline", status: "completed" },
    { id: "2", content: "Draft slide 4", activeForm: "Drafting slide 4", status: "in_progress" },
    { id: "3", content: "Add speaker notes", status: "pending" },
  ]}
/>`}
      >
        <AITodo />
      </Section>

      <Section
        id="ai-prompt"
        title="AI Prompt"
        blurb="The prompt box with a model menu, a / command menu, attachments and Stop while replying."
        snippet={`import AIPrompt from "@/components/kokonutui/ai-prompt";

<AIPrompt
  models={models}
  defaultModel="Nano"
  onSubmit={(text) => send(text)}
  onStop={stop}
  onAttach={(files) => addFiles(files)}
  commands={commands}         // [{ id, label, ... }]
/>`}
      >
        <AIPrompt />
      </Section>

      <Section
        id="ai-input-search"
        title="AI Input Search"
        blurb="A composer with a Tools menu (browse, investigate, draft, run code, reason), a model picker, and a live trace that stacks each source's avatar as it is read."
        snippet={`import AIInputSearch from "@/components/kokonutui/ai-input-search";

<AIInputSearch
  tools={tools}
  defaultTool="browse"
  models={models}
  onSearch={(query, tool, model) => search(query, tool, model)}
/>`}
      >
        <AIInputSearch />
      </Section>

      <Section
        id="ai-loading"
        title="AI Loading"
        blurb="Agent progress as a list of steps with a live log, elapsed time, and a summary when done."
        snippet={`import AILoadingState from "@/components/kokonutui/ai-loading";

<AILoadingState
  steps={steps}               // [{ id, label, detail, status }]
  collapseWhenDone
/>`}
      >
        <AILoadingState />
      </Section>

      <Section
        id="ai-text-loading"
        title="AI Text Loading"
        blurb="Thinking text with a soft wave through the letters and words that swap letter by letter."
        snippet={`import AITextLoading from "@/components/kokonutui/ai-text-loading";

<AITextLoading
  texts={["Reading your notes", "Working the algebra", "Checking the answer"]}
  label="Working"
  showElapsed
/>`}
      >
        <AITextLoading />
      </Section>

      <Section
        id="ai-tool-calls"
        title="AI Tool Calls"
        blurb="Tool calls inside a reply. Each call streams in as one row with a live timer, then they fold into a single line once the answer is ready."
        snippet={`import AIToolCalls from "@/components/kokonutui/ai-tool-calls";

<AIToolCalls
  prompt="Summarise chapter 4"
  calls={[
    { id: "1", tool: "web_search", detail: "chapter 4 summary", state: "done", result: "8 results" },
    { id: "2", tool: "read_file", detail: "chapter-4.pdf", state: "running" },
  ]}
  answer={answer}
/>`}
      >
        <AIToolCalls />
      </Section>

      <Section
        id="ai-attachment"
        title="AI Attachment"
        blurb="A file dropped into the chat uploads, then the assistant reads it page by page. Page citations in the answer light up the page they point at."
        snippet={`import AIAttachment from "@/components/kokonutui/ai-attachment";

<AIAttachment
  file={{ name: "worksheet.pdf", size: 240_000, pages: 3 }}
  status={status}             // "uploading" | "reading" | "done" | "error"
  uploaded={progress}         // 0 to 1 while uploading
  pagesRead={pagesRead}
  answer={answer}             // [{ text, pages: [1, 2] }]
/>`}
      >
        <AIAttachment />
      </Section>

      <p className="mt-10 border-t border-stroke pt-6 text-[0.8125rem] leading-relaxed text-ink-500">
        Every component above is the registry file with its demo data. Pass the props
        shown under Usage to drive it from Folio&rsquo;s own stream instead.
      </p>
    </main>
  );
}
