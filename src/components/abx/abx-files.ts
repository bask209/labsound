import { LabSoundError, type DecodedAudio } from '../../contracts';
import type { AnalysisClient } from '../../lib/worker-client';

export async function prepareStandaloneComparison(
  client: Pick<AnalysisClient, 'matching' | 'compare'>,
  reference: DecodedAudio,
  candidate: DecodedAudio,
  workspaceBytes: number,
) {
  const match = await client.matching(reference, candidate, { workspaceBytes });
  if (match.condition !== 'stable') throw new LabSoundError('E_ALIGNMENT_UNCERTAIN');
  return client.compare(reference, candidate, { workspaceBytes, prealigned: match.alignment });
}
