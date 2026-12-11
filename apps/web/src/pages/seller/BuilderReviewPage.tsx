import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { propertyApi } from '../../services/api';
import { evaluateBuilderCompleteness } from '../../utils/builderCompleteness';
import { BuilderSummaryView } from '../../components/seller/BuilderSummaryView';

export const BuilderReviewPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [propData, setPropData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    propertyApi
      .getSellerProperty(Number(id))
      .then((res) => setPropData(res))
      .catch((err) => setError(err?.response?.data?.detail || 'Failed to load property for review.'))
      .finally(() => setLoading(false));
  }, [id]);

  const completeness = useMemo(() => {
    if (!propData) {
      return { complete: false, totalRequired: 19, completedCount: 0, percent: 0, missing: [] };
    }
    const md = propData.modules_data || {};
    return evaluateBuilderCompleteness({
      projectName: propData.name || '',
      builderName: propData.seller_name || '',
      projectType: propData.property_type || '',
      city: propData.city || '',
      area: propData.locality || '',
      latitude: propData.latitude ?? null,
      longitude: propData.longitude ?? null,
      projectSizeAcres: propData.acreage ? String(propData.acreage) : '',
      noOfUnits: propData.unit_count ? String(propData.unit_count) : '',
      constructionStatus: propData.construction_status || '',
      possessionDate: propData.possession_date || '',
      phases: md.phases || [],
      blocks: md.towers || [],
      unitConfigurations: md.unit_configurations || [],
      pricingBasis: md.pricing_breakdown?.pricing_basis || md.pricing_basis || '',
      baseRate: md.pricing_breakdown?.base_rate ? String(md.pricing_breakdown.base_rate) : '',
      photos: propData.photos || [],
      contactName: md.contact?.name || propData.seller_name || '',
      contactPhone: md.contact?.phone || '',
      contactEmail: md.contact?.email || propData.seller_contact || '',
    });
  }, [propData]);

  const handlePublish = async () => {
    if (!propData?.id) return;
    setPublishing(true);
    try {
      const updated = await propertyApi.publishProperty(propData.id, propData.version);
      setPropData(updated);
      setSubmittedNotice('Published live! Your listing is now visible to customers.');
    } catch (err: any) {
      setError(err?.response?.data?.detail?.message || 'Submission failed.');
    } finally {
      setPublishing(false);
    }
  };

  if (loading) {
    return <div className="max-w-5xl mx-auto p-8 text-xs text-slate-600">Loading review summary…</div>;
  }

  if (error || !propData) {
    return (
      <div className="max-w-5xl mx-auto p-8 space-y-3 text-xs">
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-800">{error || 'Property not found'}</div>
        <Link to="/builder" className="text-blue-600 underline">Back to Builder Dashboard</Link>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-4">
      <Link to="/builder" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:underline">
        <ArrowLeft size={14} />
        <span>Back to Builder Dashboard</span>
      </Link>
      {submittedNotice && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{submittedNotice}</span>
          <Link to="/builder/properties" className="underline text-emerald-800">
            View My Listings →
          </Link>
        </div>
      )}
      <BuilderSummaryView
        propertyData={propData}
        completeness={completeness}
        onEditSection={() => navigate('/builder')}
        onPublish={handlePublish}
        isPublishing={publishing}
      />
    </div>
  );
};
