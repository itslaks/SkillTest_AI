"use client";

import { useEffect, useState, useRef } from "react";

const specs = [
  {
    value: "Editable 100%",
    label: "Admin-configurable scoring rubric (default 40/10/30/20, min 70% pass gate)",
  },
  {
    value: "XLSX · PDF · CSV",
    label: "Bulk candidate import templates plus PDF and Excel scorecard exports",
  },
  {
    value: "Public + Hidden",
    label: "Varied bug injection unlocks only after all public and hidden tests pass",
  },
  {
    value: "3 Portals",
    label: "Dedicated Candidate, Reviewer, and Admin workspaces with role scoping",
  },
];

export function MetricsSection() {
  const [isVisible, setIsVisible] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setIsVisible(true);
      },
      { threshold: 0.1 }
    );

    if (sectionRef.current) observer.observe(sectionRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      id="why-skilltest-ai"
      ref={sectionRef}
      className="relative overflow-hidden py-24 lg:py-32 border-y border-foreground/10 bg-[radial-gradient(circle_at_top,rgba(15,23,42,0.06),transparent_35%),linear-gradient(180deg,rgba(255,255,255,0.88),rgba(244,244,245,0.96))]"
    >
      <div className="pointer-events-none absolute inset-x-0 top-10 mx-auto h-56 max-w-5xl rounded-full bg-blue-300/20 blur-3xl" />
      <div className="max-w-[1400px] mx-auto px-6 lg:px-12">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-8 mb-16 lg:mb-24">
          <div>
            <span className="inline-flex items-center gap-3 text-sm font-mono text-muted-foreground mb-6">
              <span className="w-8 h-px bg-foreground/30" />
              Platform architecture
            </span>
            <h2
              className={`text-4xl lg:text-6xl font-display tracking-tight transition-all duration-700 ${
                isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"
              }`}
            >
              Built for verifiable
              <br />
              assessments.
            </h2>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {specs.map((spec, index) => (
            <div
              key={spec.label}
              className={`glass-panel tilt-sheen rounded-[2rem] p-8 lg:p-12 transition-all duration-700 ${
                isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"
              }`}
              style={{ transitionDelay: `${index * 100}ms` }}
            >
              <p className="text-[10px] uppercase tracking-[0.3em] text-muted-foreground">Specification</p>
              <div className="text-4xl lg:text-6xl font-display tracking-tight mt-2">{spec.value}</div>
              <div className="mt-4 text-base text-muted-foreground">{spec.label}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
