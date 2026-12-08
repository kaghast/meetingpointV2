import { Question, Answer, ContactFormValue, ContactSubmissionEntry } from '../types';

export function downloadCSV(filename: string, content: string) {
  // Include UTF-8 BOM so Turkish characters open cleanly in Excel
  const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeCSV(val: string): string {
  return `"${String(val || '').replace(/"/g, '""')}"`;
}

export function generateSessionAnswersCSV(questions: Question[], answers: Answer[]): string {
  const headers = ['Answer ID', 'Question ID', 'Question Title', 'Question Type', 'Participant (Anonymous)', 'Response Value', 'Submitted At'];
  const rows: string[] = [headers.map((h) => escapeCSV(h)).join(',')];

  answers.forEach((ans) => {
    const q = questions.find((item) => item.id === ans.questionId);
    const qTitle = q ? q.title : 'Deleted Question';
    let val = '';
    if (Array.isArray(ans.value)) {
      val = ans.value.join('; ');
    } else if (ans.value && typeof ans.value === 'object') {
      const contact = ans.value as ContactFormValue;
      val = [
        contact.fullName || '',
        contact.email || '',
        contact.phone ? `Tel: ${contact.phone}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
    } else {
      val = String(ans.value ?? '');
    }

    rows.push([
      escapeCSV(ans.id),
      escapeCSV(ans.questionId),
      escapeCSV(qTitle),
      escapeCSV(ans.type),
      escapeCSV(ans.participantId),
      escapeCSV(val),
      escapeCSV(ans.submittedAt),
    ].join(','));
  });

  return rows.join('\n');
}

export function generateContactsCSV(entries: ContactSubmissionEntry[]): string {
  const headers = ['Ad Soyad', 'E-posta', 'Cep Telefonu', 'Kayıt Zamanı'];
  const rows: string[] = [headers.map((h) => escapeCSV(h)).join(',')];

  entries.forEach((entry) => {
    rows.push([
      escapeCSV(entry.fullName),
      escapeCSV(entry.email),
      escapeCSV(entry.phone || ''),
      escapeCSV(new Date(entry.submittedAt).toLocaleString('tr-TR')),
    ].join(','));
  });

  return rows.join('\n');
}

