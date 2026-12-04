import React, { useEffect } from 'react';
import { LivePropertyAnalysis } from '../../components/intelligence/LivePropertyAnalysis';

let DemoPropertyAnalysisComponent: React.ComponentType | null = null;
if (import.meta.env.VITE_PROPERTY_ANALYSIS_DEMO === 'true') {
  DemoPropertyAnalysisComponent = (await import('./DemoPropertyAnalysis')).DemoPropertyAnalysis;
}

export const PropertyAnalysisPage: React.FC = () => {
  // Inject noindex meta tag into document.head
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => {
      if (meta.parentNode) {
        meta.parentNode.removeChild(meta);
      }
    };
  }, []);

  if (!DemoPropertyAnalysisComponent) {
    return <LivePropertyAnalysis />;
  }

  return <DemoPropertyAnalysisComponent />;
};

export default PropertyAnalysisPage;
