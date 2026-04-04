from __future__ import annotations

import inspect

from app.api.v1.endpoints.me_evaluations import (
    get_evaluation_overview,
    list_evaluation_history,
    list_pending_evaluations,
)


def _assert_required_role_precedes_defaulted_params(function: object) -> None:
    parameters = list(inspect.signature(function).parameters.values())
    role_index = next(
        index for index, parameter in enumerate(parameters) if parameter.name == 'role'
    )

    assert parameters[role_index].default is inspect.Parameter.empty
    assert all(
        parameter.default is not inspect.Parameter.empty
        for parameter in parameters[role_index + 1 :]
    )


def test_pending_list_endpoint_keeps_required_role_before_defaulted_params() -> None:
    _assert_required_role_precedes_defaulted_params(list_pending_evaluations)


def test_overview_endpoint_keeps_required_role_before_defaulted_params() -> None:
    _assert_required_role_precedes_defaulted_params(get_evaluation_overview)


def test_history_list_endpoint_keeps_required_role_before_defaulted_params() -> None:
    _assert_required_role_precedes_defaulted_params(list_evaluation_history)
