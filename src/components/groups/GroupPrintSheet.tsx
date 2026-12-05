import type { Student } from '../../types';

export interface GroupPrintSheetProps {
  groupName: string;
  schedule?: string;
  students: Student[];
  dateIso?: string;
}

function fmtPrintDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export function GroupPrintSheet({
  groupName,
  schedule,
  students,
  dateIso,
}: GroupPrintSheetProps) {
  const sum = students.reduce((acc, st) => acc + st.balance, 0);
  const dateStr = fmtPrintDate(dateIso ?? new Date().toISOString());

  return (
    <div className="print-only" aria-hidden="true">
      <h1>Группа «{groupName}»</h1>
      <p>
        {[dateStr, schedule, `Учеников: ${students.length}`, `Σ баланса: ${sum} RC`]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <table>
        <thead>
          <tr>
            <th style={{ width: '40px' }}>№</th>
            <th>ФИО</th>
            <th style={{ width: '96px', textAlign: 'right' }}>Баланс</th>
            <th style={{ width: '88px', textAlign: 'center' }}>Отметка</th>
          </tr>
        </thead>
        <tbody>
          {students.map((s, i) => (
            <tr key={s.id}>
              <td>{i + 1}</td>
              <td>{s.full_name}</td>
              <td style={{ textAlign: 'right' }}>{s.balance}</td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
