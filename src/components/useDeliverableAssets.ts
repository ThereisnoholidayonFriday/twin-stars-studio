import { useRunSubscription } from '../runSubscription';
import {deliverableAssetIds} from '../deliverableAssets';
import type {Project} from '../types';
export function useDeliverableAssets(project:Project){
  const { run, error } = useRunSubscription(project.skillRunId);
  return { ids: error ? [] : deliverableAssetIds(run,project.assets), error: error ? '暂时无法核对当前交付记录' : undefined };
}
