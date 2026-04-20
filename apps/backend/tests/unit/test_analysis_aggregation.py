from __future__ import annotations

from types import SimpleNamespace

from app.models.evaluations_analysis import AnalysisSentimentLabel
from app.services.evaluations.analysis_aggregation import (
    EvaluationAnalysisAggregationService,
)


def test_build_top_keywords_excludes_domain_generic_and_low_signal_terms() -> None:
    service = EvaluationAnalysisAggregationService(
        session=SimpleNamespace(),
        settings=SimpleNamespace(analysis_pipeline_keyphrase_top_k=5),
    )

    analyzed_rows = [
        SimpleNamespace(
            keyphrases=[
                SimpleNamespace(
                    normalized_keyphrase='faculty',
                    sentiment_label=AnalysisSentimentLabel.POSITIVE,
                    confidence_score=0.82,
                ),
                SimpleNamespace(
                    normalized_keyphrase='clear guidance',
                    sentiment_label=AnalysisSentimentLabel.POSITIVE,
                    confidence_score=0.91,
                ),
                SimpleNamespace(
                    normalized_keyphrase='sir',
                    sentiment_label=AnalysisSentimentLabel.POSITIVE,
                    confidence_score=0.75,
                ),
            ]
        ),
        SimpleNamespace(
            keyphrases=[
                SimpleNamespace(
                    normalized_keyphrase='clear guidance',
                    sentiment_label=AnalysisSentimentLabel.POSITIVE,
                    confidence_score=0.76,
                ),
                SimpleNamespace(
                    normalized_keyphrase='department',
                    sentiment_label=AnalysisSentimentLabel.NEUTRAL,
                    confidence_score=0.64,
                ),
                SimpleNamespace(
                    normalized_keyphrase='time',
                    sentiment_label=AnalysisSentimentLabel.NEUTRAL,
                    confidence_score=0.59,
                ),
            ]
        ),
    ]

    keywords = service._build_top_keywords(analyzed_rows=analyzed_rows)

    assert keywords == [
        {
            'normalized_keyphrase': 'clear guidance',
            'frequency': 2,
            'sentiment_label': 'positive',
        }
    ]
