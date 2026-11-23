import { useState, useCallback } from "react";
import { RoutingJob } from "../services/museService";

const STORAGE_KEY = "fieldzen_held_jobs";
const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;

export interface HeldJob extends RoutingJob {
    savedAt: string; // ISO string
}

function loadHeld(): HeldJob[] {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

function saveHeld(jobs: HeldJob[]) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(jobs));
    } catch {}
}

export function useHeldJobs() {
    const [heldJobs, setHeldJobs] = useState<HeldJob[]>(loadHeld);

    const holdJob = useCallback((job: RoutingJob) => {
        setHeldJobs((prev) => {
            if (prev.some((h) => h.id === job.id)) return prev;
            const next = [...prev, { ...job, savedAt: new Date().toISOString() }];
            saveHeld(next);
            return next;
        });
    }, []);

    const releaseJob = useCallback((id: number) => {
        setHeldJobs((prev) => {
            const next = prev.filter((h) => h.id !== id);
            saveHeld(next);
            return next;
        });
    }, []);

    const isHeld = useCallback(
        (id: number) => heldJobs.some((h) => h.id === id),
        [heldJobs]
    );

    const daysHeld = useCallback((job: HeldJob) => {
        const ms = Date.now() - new Date(job.savedAt).getTime();
        return Math.floor(ms / (24 * 60 * 60 * 1000));
    }, []);

    const isOverdue = useCallback(
        (job: HeldJob) => Date.now() - new Date(job.savedAt).getTime() >= TWO_WEEKS_MS,
        []
    );

    return { heldJobs, holdJob, releaseJob, isHeld, daysHeld, isOverdue };
}
