/** Only a completed dependency for this exact shared source permits a consumer to resume. */
export function sharedSourceReady(run: any): boolean {
  const failure = run?.failure;
  const ownerRunId = failure?.ownerRunId || failure?.metadata?.ownerRunId;
  const sourceTextKey = failure?.sourceTextKey || failure?.metadata?.sourceTextKey;
  return failure?.kind === 'model_unknown' && !!ownerRunId && ownerRunId !== run.id && !!sourceTextKey
    && Array.isArray(run.sourceDependencies) && run.sourceDependencies.some((dependency: any) =>
      dependency.sourceTextKey === sourceTextKey && ['completed', 'ready'].includes(dependency.state));
}

/** A consumer never gets retry authority; it may only read an already completed shared result. */
export function unknownRequestBlocksResume(run: any): boolean {
  return run?.failure?.kind === 'model_unknown' && !run.inFlight && !sharedSourceReady(run);
}
