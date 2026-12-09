export interface LogisticEstimator {
  kind: 'logistic';
  intercept: number;
  coefficients: number[];
}

export type TreeNode = [value: number] | [feature: number, threshold: number, left: number, right: number];

export interface TreeEstimator {
  kind: 'hist-gradient-boosting';
  intercept: number;
  trees: TreeNode[][];
}

export interface BinaryModel {
  schema: 1;
  features: string[];
  estimator: LogisticEstimator | TreeEstimator;
  calibration?: { slope: number; intercept: number };
}

export function sigmoid(value: number): number {
  const e = Math.exp(-Math.abs(value));
  return value >= 0 ? 1 / (1 + e) : e / (1 + e);
}

/** Evaluate finite features against a bundled, trusted, versioned model. */
export function predictProbability(model: BinaryModel, features: ArrayLike<number>, calibrated = true): number {
  if (model.schema !== 1 || features.length !== model.features.length) {
    throw new RangeError('Unexpected model schema or feature count');
  }
  for (let i = 0; i < features.length; i++) {
    if (!Number.isFinite(features[i])) throw new RangeError('Model features must be finite');
  }
  const estimator = model.estimator;
  let score = estimator.intercept;
  if (estimator.kind === 'logistic') {
    for (let i = 0; i < features.length; i++) score += estimator.coefficients[i] * features[i];
  } else {
    for (const tree of estimator.trees) {
      let node = tree[0];
      while (node.length === 4) {
        const [feature, threshold, left, right] = node;
        node = tree[features[feature] <= threshold ? left : right];
      }
      score += node[0];
    }
  }
  if (calibrated && model.calibration) {
    score = model.calibration.slope * score + model.calibration.intercept;
  }
  return sigmoid(score);
}
