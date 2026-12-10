
import React from "react";
import { ArrowRight } from "lucide-react";
import { getDiseaseGuidance } from "../services/diseaseGuidance.js";
import { getDiseaseResultStatusLabel } from "../../../shared/diseaseTaxonomy.js";

function GuidanceItems({ items }) {
  if (!Array.isArray(items) || items.length === 0) return null;

  return (
    <ul>
      {items.map((item, index) => (
        <li key={`${index}-${item}`}>{item}</li>
      ))}
    </ul>
  );
}

function GuidanceCard({ number, title, children }) {
  if (!children) return null;

  return (
    <div className="disease-guidance-card">
      <p className="section-kicker">{number}</p>
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function DiseaseActionGuidance({ result, onCheckAnother }) {
  const guidance = getDiseaseGuidance(result) || {};
  const ai = guidance.aiGuidance;
  const hasAi = Boolean(ai);
  const hasVerified = guidance.hasVerifiedGuidance === true;
  const imageStatus =
    getDiseaseResultStatusLabel(result?.status) || "Initial indication";

  const hasItems = (items) => Array.isArray(items) && items.length > 0;

  return (
    <section className="disease-guidance" aria-label="Crop disease guidance">
      <GuidanceCard number="IMAGE CHECK" title="Image quality">
        <p className="disease-status-text">{imageStatus}</p>
      </GuidanceCard>

      {hasVerified && (
        <GuidanceCard number="SYMPTOMS" title="What to compare">
          <GuidanceItems items={guidance.visibleSymptoms} />
          {guidance.affectedPlantParts?.length > 0 && (
            <p className="disease-guidance-detail">
              <strong>Affected parts:</strong>{" "}
              {guidance.affectedPlantParts.join(", ")}.
            </p>
          )}
          {guidance.progression && <p>{guidance.progression}</p>}
        </GuidanceCard>
      )}

      {hasVerified && (
        <>
          <GuidanceCard number="01" title="What to do now">
            <GuidanceItems items={guidance.whatToDoNow} />
          </GuidanceCard>
          <GuidanceCard number="02" title="What to avoid">
            <GuidanceItems items={guidance.whatToAvoid} />
          </GuidanceCard>
          <GuidanceCard number="03" title="Prevent further spread">
            <GuidanceItems items={guidance.prevention} />
          </GuidanceCard>
          <GuidanceCard number="04" title="Treatment guidance">
            <p>{guidance.treatment}</p>
            {guidance.source && (
              <p className="disease-guidance-source">
                Source:{" "}
                <a href={guidance.source.url} target="_blank" rel="noopener noreferrer">
                  {guidance.source.organization} — {guidance.source.title}
                </a>
                {guidance.source.reviewDate && (
                  <span> (reviewed {guidance.source.reviewDate})</span>
                )}
              </p>
            )}
          </GuidanceCard>
          <GuidanceCard number="05" title="Monitor your crop">
            <GuidanceItems items={guidance.monitor} />
          </GuidanceCard>
          <GuidanceCard number="06" title="When to contact an expert">
            <p>
              Contact a local agricultural expert if symptoms continue to
              spread, affect new plants, or damage stems or fruits. Seek
              advice before applying any pesticide or other treatment.
            </p>
          </GuidanceCard>
        </>
      )}

      {hasAi && (
        <div className="disease-guidance-card">
          <p className="section-kicker">AI-ASSISTED CROP CARE</p>
          <h3>Preliminary guidance from Gemini</h3>
          <p>
            AI-generated guidance based on the provider's initial identification.
            It is not independently verified. Follow local agricultural advice
            before taking treatment decisions.
          </p>
          <p>{ai.summary}</p>

          <GuidanceCard number="01" title="What to do now">
            <GuidanceItems items={ai.whatToDoNow} />
          </GuidanceCard>
          {hasItems(ai.whatToAvoid) && (
            <GuidanceCard number="02" title="What to avoid">
              <GuidanceItems items={ai.whatToAvoid} />
            </GuidanceCard>
          )}
          {hasItems(ai.prevention) && (
            <GuidanceCard number="03" title="Prevent further spread">
              <GuidanceItems items={ai.prevention} />
            </GuidanceCard>
          )}
          {hasItems(ai.monitor) && (
            <GuidanceCard number="04" title="Monitor your crop">
              <GuidanceItems items={ai.monitor} />
            </GuidanceCard>
          )}
          <GuidanceCard number="05" title="When to contact an expert">
            <p>{ai.expertReferral}</p>
          </GuidanceCard>
          <div className="disease-guidance-caution">{ai.caution}</div>
        </div>
      )}

      {!hasAi && !hasVerified && (
        <>
          {hasItems(guidance.whatToDoNow) && (
            <GuidanceCard number="01" title="What to do now">
              <GuidanceItems items={guidance.whatToDoNow} />
            </GuidanceCard>
          )}
          {hasItems(guidance.whatToAvoid) && (
            <GuidanceCard number="02" title="What to avoid">
              <GuidanceItems items={guidance.whatToAvoid} />
            </GuidanceCard>
          )}
          {guidance.caution && (
            <div className="disease-guidance-caution">{guidance.caution}</div>
          )}
          {guidance.treatment && (
            <GuidanceCard number="03" title="Treatment guidance">
              <p>{guidance.treatment}</p>
            </GuidanceCard>
          )}
          {guidance.expertReferral && (
            <GuidanceCard number="04" title="When to contact an expert">
              <p>{guidance.expertReferral}</p>
            </GuidanceCard>
          )}
        </>
      )}

      <div className="disease-guidance-card disease-guidance-next">
        <div>
          <p className="section-kicker">NEXT ACTION</p>
          <h3>Check another image</h3>
          <p>
            Upload another clear image if you want to check a different
            leaf or affected plant.
          </p>
        </div>
        <button
          className="button button--leaf"
          type="button"
          onClick={onCheckAnother}
        >
          Check another image <ArrowRight size={15} />
        </button>
      </div>
    </section>
  );
}
