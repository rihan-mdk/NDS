"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import BottomUpLetters from "@/components/ui/bottom-up-letters";

const SESSION_KEY = "nds_intro_seen_v1";

export function IntroSplash() {
  const pathname = usePathname();
  const shouldReduceMotion = useReducedMotion();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Skip intro on admin routes
    if (pathname?.startsWith("/admin")) return;

    try {
      const alreadySeen = sessionStorage.getItem(SESSION_KEY);
      if (!alreadySeen) {
        setVisible(true);
        sessionStorage.setItem(SESSION_KEY, "1");
      }
    } catch {
      // If sessionStorage is unavailable, skip gracefully
    }
  }, [pathname]);

  useEffect(() => {
    if (!visible) return;
    const duration = shouldReduceMotion ? 600 : 2700;
    const timer = setTimeout(() => {
      setVisible(false);
    }, duration);
    return () => clearTimeout(timer);
  }, [visible, shouldReduceMotion]);

  const drawEase = [0.22, 1, 0.36, 1] as const;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="nds-intro-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          onClick={() => setVisible(false)}
          aria-label="Neel's Designer Studio Intro"
          className="fixed inset-0 z-[100] bg-[#FDFBF8] text-[#191919] flex flex-col items-center justify-center px-6 select-none cursor-pointer"
        >
          {/* Drawn Brand Emblem — Transparent SVG matching the exact N + Crown crest */}
          <div className="mb-6 sm:mb-7">
            <svg
              viewBox="0 0 120 120"
              className="w-24 h-24 sm:w-28 sm:h-28 text-[#191919]"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              {/* Outer circular ring */}
              <motion.circle
                cx="60"
                cy="60"
                r="50"
                stroke="currentColor"
                strokeWidth="3.5"
                strokeLinecap="round"
                initial={{ pathLength: 0, opacity: 0.3 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.75, ease: drawEase }}
              />

              {/* Left vertical stem + serifs */}
              <motion.path
                d="M 35 50 L 42 50 L 42 86 L 47 86 L 47 89 L 33 89 L 33 86 L 38 86 L 38 53 L 35 53 Z"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinejoin="round"
                initial={{ pathLength: 0, fill: "rgba(25,25,25,0)" }}
                animate={{ pathLength: 1, fill: "rgba(25,25,25,1)" }}
                transition={{
                  pathLength: { duration: 0.55, delay: 0.25, ease: drawEase },
                  fill: { duration: 0.3, delay: 0.8 },
                }}
              />

              {/* Lower parallel diagonal */}
              <motion.path
                d="M 39 51 L 44 51 L 74 83 L 69 83 Z"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinejoin="round"
                initial={{ pathLength: 0, fill: "rgba(25,25,25,0)" }}
                animate={{ pathLength: 1, fill: "rgba(25,25,25,1)" }}
                transition={{
                  pathLength: { duration: 0.5, delay: 0.35, ease: drawEase },
                  fill: { duration: 0.3, delay: 0.82 },
                }}
              />

              {/* Upper sweeping serif diagonal */}
              <motion.path
                d="M 31 38 L 46 38 C 56 49, 68 62, 82 71 C 78 73, 73 72, 68 68 L 43 42 L 31 41 Z"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinejoin="round"
                initial={{ pathLength: 0, fill: "rgba(25,25,25,0)" }}
                animate={{ pathLength: 1, fill: "rgba(25,25,25,1)" }}
                transition={{
                  pathLength: { duration: 0.6, delay: 0.45, ease: drawEase },
                  fill: { duration: 0.3, delay: 0.85 },
                }}
              />

              {/* Right vertical pillar + top & bottom serifs */}
              <motion.path
                d="M 67 43 L 81 43 L 81 46 L 77 46 L 77 86 L 82 86 L 82 89 L 67 89 L 67 86 L 72 86 L 72 46 L 67 46 Z"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinejoin="round"
                initial={{ pathLength: 0, fill: "rgba(25,25,25,0)" }}
                animate={{ pathLength: 1, fill: "rgba(25,25,25,1)" }}
                transition={{
                  pathLength: { duration: 0.55, delay: 0.55, ease: drawEase },
                  fill: { duration: 0.3, delay: 0.88 },
                }}
              />

              {/* 5-point Crown above right pillar */}
              <motion.path
                d="M 67 39 L 63 29 L 69 33 L 71 25 L 74 32 L 77 25 L 79 33 L 85 29 L 81 39 Z"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinejoin="round"
                initial={{ pathLength: 0, fill: "rgba(25,25,25,0)" }}
                animate={{ pathLength: 1, fill: "rgba(25,25,25,1)" }}
                transition={{
                  pathLength: { duration: 0.5, delay: 0.72, ease: drawEase },
                  fill: { duration: 0.3, delay: 0.95 },
                }}
              />

              {/* Crown base band */}
              <motion.rect
                x="67"
                y="40"
                width="14"
                height="2"
                rx="0.5"
                stroke="currentColor"
                strokeWidth="0.8"
                initial={{ pathLength: 0, fill: "rgba(25,25,25,0)", opacity: 0 }}
                animate={{ pathLength: 1, fill: "rgba(25,25,25,1)", opacity: 1 }}
                transition={{ duration: 0.3, delay: 0.88 }}
              />
            </svg>
          </div>

          {/* Brand Name — appears after logo finishes drawing */}
          <div className="overflow-hidden text-center">
            <BottomUpLetters
              delay={1050}
              stagger={42}
              className="block font-serif text-xl sm:text-3xl tracking-[0.22em] sm:tracking-[0.28em] uppercase text-[#191919] font-normal"
            >
              NEEL&apos;S DESIGNER STUDIO
            </BottomUpLetters>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
