'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, CheckCircle2, Clock, XCircle } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { apiRequest } from '@/lib/api-client';

interface MetricsResponse {
  summary: {
    totalRuns: number;
    completedRuns: number;
    failedRuns: number;
    pausedRuns: number;
    activeRuns: number;
    successRate: number;
    totalTasks: number;
    pendingTasks: number;
    completedTasks: number;
    rejectedTasks: number;
  };
  dailyRuns: Array<{
    date: string;
    total: number;
    completed: number;
    failed: number;
    paused: number;
  }>;
  byWorkflow: Array<{
    workflowId: string;
    workflowName: string;
    total: number;
    completed: number;
    failed: number;
    paused: number;
  }>;
}

export default function MetricsPage() {
  const [days, setDays] = useState<7 | 30>(7);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const params = new URLSearchParams();
  if (fromDate || toDate) {
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);
  } else {
    params.set('days', String(days));
  }

  const { data: res, isLoading } = useQuery({
    queryKey: ['run-metrics', days, fromDate, toDate],
    queryFn: () => apiRequest<MetricsResponse>(`/api/v1/runs/metrics?${params.toString()}`),
    refetchInterval: 10_000,
  });

  const summary = res?.data?.summary;
  const dailyRuns = res?.data?.dailyRuns ?? [];
  const byWorkflow = res?.data?.byWorkflow ?? [];
  const chartData = dailyRuns.map((d) => ({
    ...d,
    shortDate: d.date.slice(5),
  }));

  return (
    <div className="flex h-screen flex-col gap-5 overflow-y-auto p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950">Workflow Metrics</h1>
          <p className="text-sm text-neutral-500">
            Execution volume, completion rate, and human-task metrics
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <Button
            size="sm"
            variant={!fromDate && !toDate && days === 7 ? 'default' : 'outline'}
            onClick={() => {
              setFromDate('');
              setToDate('');
              setDays(7);
            }}
          >
            Last 7 Days
          </Button>
          <Button
            size="sm"
            variant={!fromDate && !toDate && days === 30 ? 'default' : 'outline'}
            onClick={() => {
              setFromDate('');
              setToDate('');
              setDays(30);
            }}
          >
            Last 30 Days
          </Button>
          <div className="w-40">
            <DatePicker value={fromDate} placeholder="From date..." onChange={setFromDate} />
          </div>
          <div className="w-40">
            <DatePicker value={toDate} placeholder="To date..." onChange={setToDate} />
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex items-center justify-between pt-5">
            <div>
              <p className="text-xs font-medium text-neutral-500">Total Runs</p>
              <p className="mt-1 text-2xl font-bold text-neutral-950">
                {isLoading ? '—' : (summary?.totalRuns ?? 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-neutral-400">
                {summary?.activeRuns ?? 0} currently running
              </p>
            </div>
            <Activity className="h-8 w-8 text-neutral-950 opacity-75" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between pt-5">
            <div>
              <p className="text-xs font-medium text-neutral-500">Completed</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">
                {isLoading ? '—' : (summary?.completedRuns ?? 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-neutral-500">
                {summary?.successRate ?? 0}% success rate
              </p>
            </div>
            <CheckCircle2 className="h-8 w-8 text-emerald-500 opacity-80" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between pt-5">
            <div>
              <p className="text-xs font-medium text-neutral-500">Paused / Tasks</p>
              <p className="mt-1 text-2xl font-bold text-amber-600">
                {isLoading ? '—' : (summary?.pausedRuns ?? 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-neutral-500">
                {summary?.pendingTasks ?? 0} pending · {summary?.completedTasks ?? 0} done
              </p>
            </div>
            <Clock className="h-8 w-8 text-amber-500 opacity-80" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between pt-5">
            <div>
              <p className="text-xs font-medium text-neutral-500">Failed</p>
              <p className="mt-1 text-2xl font-bold text-rose-600">
                {isLoading ? '—' : (summary?.failedRuns ?? 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-neutral-500">
                {summary?.rejectedTasks ?? 0} tasks rejected
              </p>
            </div>
            <XCircle className="h-8 w-8 text-rose-500 opacity-80" />
          </CardContent>
        </Card>
      </div>

      {/* Daily Runs Chart + Workflow Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <h2 className="text-sm font-semibold text-neutral-950">Date-wise Runs</h2>
          </CardHeader>
          <CardContent>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                  <XAxis
                    dataKey="shortDate"
                    tick={{ fontSize: 11, fill: '#737373' }}
                    axisLine={{ stroke: '#d4d4d4' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#737373' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '12px',
                      borderColor: '#e5e5e5',
                      backgroundColor: 'rgba(255,255,255,0.95)',
                    }}
                    labelFormatter={(label) => `Date: ${label}`}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="completed"
                    name="Completed"
                    stackId="runs"
                    fill="#10b981"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="paused"
                    name="Paused"
                    stackId="runs"
                    fill="#f59e0b"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="failed"
                    name="Failed"
                    stackId="runs"
                    fill="#f43f5e"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-sm font-semibold text-neutral-950">Runs by Workflow</h2>
          </CardHeader>
          <CardContent className="divide-y divide-neutral-950/[0.06] p-0 max-h-80 overflow-y-auto">
            {byWorkflow.length === 0 && (
              <p className="p-5 text-xs text-neutral-500">No workflow runs in this period.</p>
            )}
            {byWorkflow.map((wf) => (
              <div
                key={wf.workflowId}
                className="flex items-center justify-between px-5 py-3 text-xs"
              >
                <span className="font-semibold text-neutral-900 truncate">{wf.workflowName}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Badge variant="outline">{wf.total} total</Badge>
                  <Badge variant="success">{wf.completed} done</Badge>
                  {wf.paused > 0 && <Badge variant="warning">{wf.paused} paused</Badge>}
                  {wf.failed > 0 && <Badge variant="danger">{wf.failed} failed</Badge>}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
