"use client";

import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";

const capabilities = [
  {
    name: "Coding Assessments",
    description: "AI pair programming + bug fixing",
    highlight: "Sandbox IDE",
    features: [
      "Monaco Python & JavaScript IDE",
      "Live Token Budget Meter",
      "Public & Hidden Test Execution",
      "Post-Pass Varied Bug Injection",
      "Multi-Question Batch Assignment",
    ],
    cta: "Candidate Portal",
    href: "/login",
  },
  {
    name: "Admin & Onboarding",
    description: "Bulk import & scoring control",
    highlight: "End-to-End",
    features: [
      "Bulk Upload (Excel, CSV, TXT, PDF)",
      "Downloadable Excel & CSV Templates",
      "Editable Criteria Weights (Sum 100%)",
      "AI / File / Manual Challenge Builder",
      "MCQ Quiz Generator & Assignments",
      "Reviewer Access Scoping",
    ],
    cta: "Create Account",
    href: "/register",
    popular: true,
  },
  {
    name: "Reports & Proctoring",
    description: "Explainable scoring & exports",
    highlight: "PDF & Excel",
    features: [
      "Interactive Multi-Color Recharts",
      "One-Click PDF & Excel Scorecard Export",
      "Reviewer Score Overrides with Reason",
      "Webcam Face, Gaze & Phone Detection",
      "Session Recording & Evidence Playback",
      "Cohort Scatter & Pillar Comparisons",
    ],
    cta: "Sign In",
    href: "/login",
  },
];

export function PricingSection() {
  return (
    <section id="highlights" className="relative py-32 lg:py-40 border-t border-foreground/10">
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        {/* Header */}
        <div className="max-w-3xl mb-20">
          <span className="font-mono text-xs tracking-widest text-muted-foreground uppercase block mb-6">
            Platform Highlights
          </span>
          <h2 className="font-display text-5xl md:text-6xl lg:text-7xl tracking-tight text-foreground mb-6">
            Everything in one
            <br />
            <span className="text-stroke">place</span>
          </h2>
          <p className="text-lg text-muted-foreground max-w-xl">
            From automated governance to massive scale training reporting. SkillTest_AI is the complete package.
          </p>
        </div>

        {/* Highlight Cards */}
        <div className="grid md:grid-cols-3 gap-px bg-foreground/10">
          {capabilities.map((item, idx) => (
            <div
              key={item.name}
              className={`relative p-8 lg:p-12 bg-background ${
                item.popular ? "md:-my-4 md:py-12 lg:py-16 border-2 border-foreground" : ""
              }`}
            >
              {item.popular && (
                <span className="absolute -top-3 left-8 px-3 py-1 bg-foreground text-primary-foreground text-xs font-mono uppercase tracking-widest">
                  Key Feature
                </span>
              )}

              {/* Card Header */}
              <div className="mb-8">
                <span className="font-mono text-xs text-muted-foreground">
                  {String(idx + 1).padStart(2, "0")}
                </span>
                <h3 className="font-display text-3xl text-foreground mt-2">{item.name}</h3>
                <p className="text-sm text-muted-foreground mt-2">{item.description}</p>
              </div>

              {/* Highlight Label */}
              <div className="mb-8 pb-8 border-b border-foreground/10">
                <span className="font-display text-4xl text-foreground">{item.highlight}</span>
              </div>

              {/* Features */}
              <ul className="space-y-4 mb-10">
                {item.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-3">
                    <Check className="w-4 h-4 text-foreground mt-0.5 shrink-0" />
                    <span className="text-sm text-muted-foreground">{feature}</span>
                  </li>
                ))}
              </ul>

              <Link
                href={item.href}
                className={`w-full py-4 flex items-center justify-center gap-2 text-sm font-medium transition-all group ${
                  item.popular
                    ? "bg-foreground text-primary-foreground hover:bg-foreground/90"
                    : "border border-foreground/20 text-foreground hover:border-foreground hover:bg-foreground/5"
                }`}
              >
                {item.cta}
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </div>
          ))}
        </div>

        {/* Bottom Note */}
        <p className="mt-12 text-center text-sm text-muted-foreground">
          Transparent organization licensing with no hidden fees or surprise charges. Read our{' '}
          <Link href="/refund" className="underline underline-offset-4 hover:text-foreground transition-colors">
            Refund &amp; Billing Policy
          </Link>{' '}
          or{' '}
          <Link href="/auth/sign-up" className="underline underline-offset-4 hover:text-foreground transition-colors">
            create an account
          </Link>.
        </p>
      </div>
    </section>
  );
}
