from __future__ import annotations

import argparse
import csv
from collections import defaultdict
from pathlib import Path


MAJOR_DEPARTMENT_PATTERNS: tuple[tuple[str, str], ...] = (
    ('-basic-ed-', 'basic-ed'),
    ('-senior-high-', 'senior-high'),
    ('-college-', 'college'),
)


def _detect_major_department_slug(filename: str) -> str | None:
    lowered = filename.lower()
    for marker, slug in MAJOR_DEPARTMENT_PATTERNS:
        if marker in lowered:
            return slug
    return None


def _load_csv_rows(path: Path) -> tuple[tuple[str, ...], list[list[str]]]:
    with path.open('r', encoding='utf-8-sig', newline='') as handle:
        reader = csv.reader(handle)
        try:
            header = tuple(next(reader))
        except StopIteration as exc:
            raise ValueError(f'{path} is empty.') from exc
        rows = [row for row in reader]
    return header, rows


def _write_csv(path: Path, header: tuple[str, ...], rows: list[list[str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('w', encoding='utf-8', newline='') as handle:
        writer = csv.writer(handle, lineterminator='\n')
        writer.writerow(header)
        writer.writerows(rows)


def regroup_historical_import_csvs(*, input_dir: Path, output_dir: Path) -> list[Path]:
    written_paths: list[Path] = []
    for term_dir in sorted(path for path in input_dir.iterdir() if path.is_dir()):
        grouped_paths: dict[str, list[Path]] = defaultdict(list)
        for csv_path in sorted(term_dir.glob('*.csv')):
            major_department_slug = _detect_major_department_slug(csv_path.name)
            if major_department_slug is None:
                continue
            grouped_paths[major_department_slug].append(csv_path)

        for major_department_slug, csv_paths in grouped_paths.items():
            exports_by_header: dict[tuple[str, ...], list[list[str]]] = defaultdict(list)
            for csv_path in csv_paths:
                header, rows = _load_csv_rows(csv_path)
                exports_by_header[header].extend(rows)

            output_term_dir = output_dir / term_dir.name
            if len(exports_by_header) == 1:
                header, rows = next(iter(exports_by_header.items()))
                output_path = output_term_dir / f'{term_dir.name}-{major_department_slug}.csv'
                _write_csv(output_path, header, rows)
                written_paths.append(output_path)
                continue

            for index, (header, rows) in enumerate(sorted(exports_by_header.items()), start=1):
                output_path = (
                    output_term_dir / f'{term_dir.name}-{major_department_slug}-part-{index}.csv'
                )
                _write_csv(output_path, header, rows)
                written_paths.append(output_path)

    return written_paths


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description='Merge historical import CSVs into one file per major department.'
    )
    parser.add_argument(
        '--input-dir',
        type=Path,
        default=Path('docs/temp'),
        help='Directory containing the per-term historical CSV folders.',
    )
    parser.add_argument(
        '--output-dir',
        type=Path,
        default=Path('docs/temp/grouped'),
        help='Directory where grouped CSVs will be written.',
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    written_paths = regroup_historical_import_csvs(
        input_dir=args.input_dir,
        output_dir=args.output_dir,
    )
    for path in written_paths:
        print(path)
    print(f'Wrote {len(written_paths)} grouped CSV file(s).')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
