import { useRef, useState } from "react";

import { api, errorMessage, type Params } from "@/lib/api";

type DownloadRequest = { path: string; label: string; params?: Params };
type DownloadState =
  | { status: "pending"; request: DownloadRequest }
  | { status: "failed"; request: DownloadRequest; error: string }
  | { status: "complete"; filename: string };

export function useReportDownload() {
  const [state, setState] = useState<DownloadState>();
  const active = useRef(false);

  async function download(request: DownloadRequest) {
    if (active.current) return;
    active.current = true;
    setState({ status: "pending", request });
    try {
      setState({ status: "complete", filename: await api.download(request.path, request.params) });
    } catch (error) {
      setState({ status: "failed", request, error: errorMessage(error) });
    } finally {
      active.current = false;
    }
  }

  return { state, download };
}
