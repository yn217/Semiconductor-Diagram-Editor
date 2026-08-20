import type { SampleEntry } from '../core/io/sampleReader';
import './sampleGallery.css';

interface SampleGalleryProps {
  samples: readonly SampleEntry[];
  onOpen: (projectPath: string) => void;
  disabled?: boolean;
}

export function SampleGallery({ samples, onOpen, disabled = false }: SampleGalleryProps) {
  const featured = samples.filter((sample) => sample.featured);
  const others = samples.filter((sample) => !sample.featured);

  return (
    <section className="sample-gallery" aria-labelledby="sample-gallery-title">
      <div className="sample-gallery__heading">
        <div>
          <h3 id="sample-gallery-title">機能別サンプル</h3>
          <p>回路JSON、配置JSON、diagram.cssをまとめて読み込みます。</p>
        </div>
        <span className="sample-gallery__count">{featured.length} samples</span>
      </div>

      <div className="sample-gallery__grid">
        {featured.map((sample) => (
          <button
            key={sample.id}
            type="button"
            className="sample-card"
            onClick={() => onOpen(sample.projectPath)}
            disabled={disabled}
          >
            <span className="sample-card__format">
              <span>JSON</span>
              {sample.hasCss ? <span>CSS</span> : undefined}
            </span>
            <strong>{sample.label}</strong>
            <span className="sample-card__description">{sample.description}</span>
            <span className="sample-card__features">
              {sample.features.map((feature) => (
                <span key={feature}>{feature}</span>
              ))}
            </span>
          </button>
        ))}
      </div>

      <details className="sample-gallery__others">
        <summary>既存サンプルを開く</summary>
        <div className="sample-gallery__other-buttons">
          {others.map((sample) => (
            <button key={sample.id} type="button" onClick={() => onOpen(sample.projectPath)} disabled={disabled}>
              {sample.label}
              <small>{sample.hasCss ? 'JSON + CSS' : 'JSON'}</small>
            </button>
          ))}
        </div>
      </details>
    </section>
  );
}
