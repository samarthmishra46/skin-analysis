"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const BAR = "#7c3aed";
const GRID = "#e4e4e7";
const AXIS = { fontSize: 12, fill: "#71717a" };

/** Single series → one hue, no legend (the card title names it), tooltip on hover. */
export function ScansChart({ data }: { data: { date: string; scans: number }[] }) {
  return (
    <div className="h-56 w-full" role="img" aria-label="Scans per day, last 30 days">
      <ResponsiveContainer>
        <BarChart
          data={data}
          margin={{ top: 8, right: 8, bottom: 0, left: -16 }}
          barCategoryGap={2}
        >
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis
            dataKey="date"
            tick={AXIS}
            tickLine={false}
            axisLine={false}
            tickFormatter={(d: string) => d.slice(5)}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} width={40} />
          <Tooltip
            cursor={{ fill: "rgba(124,58,237,0.08)" }}
            formatter={(v) => [String(v), "Scans"]}
            labelFormatter={(l) => String(l)}
          />
          <Bar dataKey="scans" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ConcernChart({ data }: { data: { name: string; count: number; share: number }[] }) {
  return (
    <div
      style={{ height: Math.max(120, data.length * 32 + 24) }}
      className="w-full"
      role="img"
      aria-label="Most common concerns"
    >
      <ResponsiveContainer>
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 0, right: 24, bottom: 0, left: 8 }}
          barCategoryGap={6}
        >
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis
            type="number"
            allowDecimals={false}
            tick={AXIS}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            type="category"
            dataKey="name"
            tick={AXIS}
            tickLine={false}
            axisLine={false}
            width={150}
          />
          <Tooltip
            cursor={{ fill: "rgba(124,58,237,0.08)" }}
            formatter={(v, _n, p) => [
              `${v} scans (${Math.round((p.payload as { share: number }).share * 100)}%)`,
              "Found in",
            ]}
          />
          <Bar dataKey="count" fill={BAR} radius={[0, 4, 4, 0]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
