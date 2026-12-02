"use client";

import { useState } from "react";

const workflows = [
  {
    summary: "Bulk upload candidate rosters via Excel, CSV, TXT, or PDF, customize the 100-point rubric weights, and assign coding challenges and MCQ quizzes.",
    roleLabel: "Admins",
    scope: "Onboarding, Criteria & Scheduling",
    capability: "Bulk Import + Editable Weights",
  },
  {
    summary: "Inspect prompt evolution, code diffs, and hidden test outcomes with AI summaries, score overrides, and cohort PDF/Excel exports.",
    roleLabel: "Technical Reviewers",
    scope: "Code & Prompt Evaluation",
    capability: "Multi-Chart Review Console",
  },
  {
    summary: "Solve challenges in a proctored Python/JS workspace, unlock mid-test bug fixes once all tests pass, and download interactive PDF/Excel reports.",
    roleLabel: "Candidates",
    scope: "Coding & MCQ Assessments",
    capability: "Sandbox IDE + Bug Debugging",
  },
];

export function TestimonialsSection() {
  const [activeIndex, setActiveIndex] = useState(0);
  const activeWorkflow = workflows[activeIndex];

  return (
    <section className="relative py-32 lg:py-40 border-t border-foreground/10 lg:pb-14">
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        <div className="flex items-center gap-4 mb-16">
          <span className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
            Built for every role
          </span>
          <div className="flex-1 h-px bg-foreground/10" />
          <span className="font-mono text-xs text-muted-foreground">
            {String(activeIndex + 1).padStart(2, "0")} / {String(workflows.length).padStart(2, "0")}
          </span>
        </div>

        <div className="grid lg:grid-cols-12 gap-12 lg:gap-20">
          <div className="lg:col-span-8">
            <blockquote className="transition-all duration-300">
              <p className="font-display text-3xl md:text-5xl leading-[1.15] tracking-tight text-foreground">
                {activeWorkflow.summary}
              </p>
            </blockquote>

            <div className="mt-10 flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-foreground/5 border border-foreground/15 flex items-center justify-center">
                <span className="font-display text-lg text-foreground">
                  {activeWorkflow.roleLabel.charAt(0)}
                </span>
              </div>
              <div>
                <p className="text-lg font-medium text-foreground">{activeWorkflow.roleLabel}</p>
                <p className="text-muted-foreground text-sm">{activeWorkflow.scope}</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 flex flex-col justify-center">
            <div className="p-8 border border-foreground/15">
              <span className="font-mono text-xs tracking-widest text-muted-foreground uppercase block mb-4">
                Core Capability
              </span>
              <p className="font-display text-2xl md:text-3xl text-foreground">
                {activeWorkflow.capability}
              </p>
            </div>

            <div className="flex gap-2 mt-8" role="tablist" aria-label="Select role workflow">
              {workflows.map((item, idx) => (
                <button
                  key={item.roleLabel}
                  type="button"
                  role="tab"
                  aria-selected={idx === activeIndex}
                  aria-label={`Show ${item.roleLabel} workflow`}
                  onClick={() => setActiveIndex(idx)}
                  className={`h-2.5 rounded-full transition-all duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground ${
                    idx === activeIndex
                      ? "w-8 bg-foreground"
                      : "w-2.5 bg-foreground/30 hover:bg-foreground/50"
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
