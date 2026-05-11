'use client';

import { motion } from 'framer-motion';

/** Animated, scrubbable architecture diagram on the landing page. */
export function ArchitectureDiagram() {
  return (
    <svg
      viewBox="0 0 800 360"
      className="w-full h-auto text-foreground"
      role="img"
      aria-label="Architecture diagram"
    >
      <defs>
        <linearGradient id="grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#9945FF" />
          <stop offset="100%" stopColor="#14F195" />
        </linearGradient>
        <filter id="glow">
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* nodes */}
      {NODES.map((n) => (
        <g key={n.id}>
          <motion.rect
            x={n.x}
            y={n.y}
            width={n.w}
            height={n.h}
            rx={12}
            fill="rgba(20,20,30,0.6)"
            stroke="url(#grad)"
            strokeWidth={1}
            initial={{ opacity: 0, y: n.y + 6 }}
            whileInView={{ opacity: 1, y: n.y }}
            viewport={{ once: true }}
            transition={{ delay: n.d, duration: 0.5 }}
          />
          <motion.text
            x={n.x + n.w / 2}
            y={n.y + n.h / 2 + 5}
            textAnchor="middle"
            fontSize={14}
            fill="currentColor"
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            transition={{ delay: n.d + 0.1 }}
          >
            {n.label}
          </motion.text>
        </g>
      ))}

      {/* edges */}
      {EDGES.map((e, i) => (
        <motion.path
          key={i}
          d={e.d}
          stroke="url(#grad)"
          strokeWidth={1.5}
          fill="none"
          strokeDasharray="4 6"
          initial={{ pathLength: 0, opacity: 0 }}
          whileInView={{ pathLength: 1, opacity: 0.9 }}
          viewport={{ once: true }}
          transition={{ delay: 0.4 + i * 0.08, duration: 0.6 }}
          filter="url(#glow)"
        />
      ))}
    </svg>
  );
}

const NODES = [
  { id: 'merchant', label: 'Merchant', x: 30, y: 40, w: 130, h: 50, d: 0 },
  { id: 'browser', label: 'Browser (encrypt)', x: 30, y: 150, w: 160, h: 50, d: 0.05 },
  { id: 'oauth', label: 'Razorpay / Paystack', x: 30, y: 260, w: 160, h: 50, d: 0.1 },
  { id: 'arcium', label: 'Arcium MPC', x: 320, y: 90, w: 160, h: 60, d: 0.2 },
  { id: 'credit', label: 'credit-line program', x: 320, y: 200, w: 180, h: 60, d: 0.25 },
  { id: 'sas', label: 'SAS attestation', x: 600, y: 40, w: 160, h: 60, d: 0.3 },
  { id: 'usdc', label: 'USDC vault', x: 600, y: 160, w: 160, h: 60, d: 0.35 },
  { id: 'wallet', label: 'Privy wallet', x: 600, y: 280, w: 160, h: 60, d: 0.4 },
];

const EDGES = [
  { d: 'M 110 90 V 150' },
  { d: 'M 110 200 V 260' },
  { d: 'M 190 175 H 320 V 120' },
  { d: 'M 480 120 H 510 V 220 H 500' },
  { d: 'M 500 220 H 600 V 70' },
  { d: 'M 500 220 H 600 V 190' },
  { d: 'M 600 190 H 760 V 310 H 760' },
];
