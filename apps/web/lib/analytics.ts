import "server-only";
import { CONCERNS, type ConcernId } from "@repo/core";
import { ConversionEvent, Scan, UsageRecord } from "@repo/db";
import type { Types } from "mongoose";
import { currentPeriod } from "./scans";

export interface BrandAnalytics {
  days: { date: string; scans: number; completed: number }[];
  totals: {
    scans: number;
    completed: number;
    completionRate: number | null;
    addToCartScans: number;
    addToCartRate: number | null;
    orders: number;
    revenueMinor: number;
    avgLatencyMs: number | null;
    aiCostUsd: number;
    scansThisMonth: number;
  };
  concerns: { id: ConcernId; name: string; count: number; share: number }[];
}

export async function brandAnalytics(brandId: Types.ObjectId, days = 30): Promise<BrandAnalytics> {
  const since = new Date(Date.now() - days * 86_400_000);
  since.setUTCHours(0, 0, 0, 0);
  const match = { brandId, createdAt: { $gte: since } };

  const [daily, totals, concernAgg, atc, orders, usage] = await Promise.all([
    Scan.aggregate<{ _id: string; scans: number; completed: number }>([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          scans: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] } },
        },
      },
    ]),
    Scan.aggregate<{ scans: number; completed: number; latency: number | null; cost: number }>([
      { $match: match },
      {
        $group: {
          _id: null,
          scans: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] } },
          latency: { $avg: { $cond: [{ $gt: ["$latencyMs", 0] }, "$latencyMs", null] } },
          cost: { $sum: { $ifNull: ["$costUsd", 0] } },
        },
      },
    ]),
    Scan.aggregate<{ _id: ConcernId; count: number }>([
      { $match: { ...match, status: "COMPLETED" } },
      { $unwind: "$result.concerns" },
      { $match: { "result.concerns.redFlag": { $ne: true } } },
      { $group: { _id: { scan: "$_id", c: "$result.concerns.concernId" } } },
      { $group: { _id: "$_id.c", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 10 },
    ]),
    ConversionEvent.distinct("scanId", {
      brandId,
      type: "ADD_TO_CART",
      createdAt: { $gte: since },
    }),
    ConversionEvent.aggregate<{ orders: number; revenue: number }>([
      { $match: { brandId, type: "ORDER", createdAt: { $gte: since } } },
      {
        $group: {
          _id: null,
          orders: { $sum: 1 },
          revenue: { $sum: { $ifNull: ["$valueMinor", 0] } },
        },
      },
    ]),
    UsageRecord.findOne({ brandId, period: currentPeriod() }).lean(),
  ]);

  const byDay = new Map(daily.map((d) => [d._id, d]));
  const series: BrandAnalytics["days"] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    series.push({
      date: d,
      scans: byDay.get(d)?.scans ?? 0,
      completed: byDay.get(d)?.completed ?? 0,
    });
  }
  const t = totals[0] ?? { scans: 0, completed: 0, latency: null, cost: 0 };
  const completedScans = t.completed;
  return {
    days: series,
    totals: {
      scans: t.scans,
      completed: completedScans,
      completionRate: t.scans ? completedScans / t.scans : null,
      addToCartScans: atc.length,
      addToCartRate: completedScans ? atc.length / completedScans : null,
      orders: orders[0]?.orders ?? 0,
      revenueMinor: orders[0]?.revenue ?? 0,
      avgLatencyMs: t.latency ? Math.round(t.latency) : null,
      aiCostUsd: Math.round(t.cost * 10000) / 10000,
      scansThisMonth: usage?.scans ?? 0,
    },
    concerns: concernAgg.map((c) => ({
      id: c._id,
      name: CONCERNS[c._id]?.name ?? c._id,
      count: c.count,
      share: completedScans ? c.count / completedScans : 0,
    })),
  };
}
