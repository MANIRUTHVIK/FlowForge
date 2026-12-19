'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { apiRequest } from '@/lib/api-client';

interface AuditLogRow {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string;
  createdAt: string;
}

interface AuditLogsResponse {
  items: AuditLogRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export default function AuditLogsPage() {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const limit = 15;

  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('limit', String(limit));
  if (fromDate) params.set('from', fromDate);
  if (toDate) params.set('to', toDate);

  const { data: auditRes, isLoading } = useQuery({
    queryKey: ['audit-logs', page, fromDate, toDate],
    queryFn: () => apiRequest<AuditLogsResponse>(`/api/v1/tenant/audit-logs?${params.toString()}`),
  });

  const data = auditRes?.data;

  return (
    <div className="flex h-screen flex-col p-8 space-y-4 overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950">Audit Logs</h1>
          <p className="text-sm text-neutral-500">
            Immutable compliance history of all write actions in your tenant
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <label className="mb-1 block text-xs font-medium text-neutral-700">From Date</label>
            <DatePicker
              value={fromDate}
              placeholder="From date..."
              onChange={(val) => {
                setFromDate(val);
                setPage(1);
              }}
            />
          </div>
          <div className="w-44">
            <label className="mb-1 block text-xs font-medium text-neutral-700">To Date</label>
            <DatePicker
              value={toDate}
              placeholder="To date..."
              onChange={(val) => {
                setToDate(val);
                setPage(1);
              }}
            />
          </div>
          {(fromDate || toDate) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setFromDate('');
                setToDate('');
                setPage(1);
              }}
            >
              Clear
            </Button>
          )}
        </div>
      </div>

      <Card className="flex min-h-0 flex-1 flex-col">
        <CardContent className="flex-1 overflow-y-auto divide-y divide-neutral-950/[0.06] p-0">
          {isLoading && <p className="p-5 text-sm text-neutral-500">Loading audit logs...</p>}
          {!isLoading && (data?.items ?? []).length === 0 && (
            <p className="p-5 text-sm text-neutral-500">No audit logs found for the selected range.</p>
          )}
          {(data?.items ?? []).map((log) => (
            <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{log.action}</Badge>
                <span className="text-neutral-600">
                  {log.resourceType}{' '}
                  <code className="font-mono text-[11px] text-neutral-500">({log.resourceId})</code>
                </span>
              </div>
              <span className="text-neutral-400">{new Date(log.createdAt).toLocaleString()}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      {data && data.total > 0 && (
        <div className="flex shrink-0 items-center justify-between text-xs text-neutral-600">
          <span>
            Showing page <strong>{data.page}</strong> of <strong>{data.totalPages}</strong> (
            {data.total} total)
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Previous
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= data.totalPages}
              onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
