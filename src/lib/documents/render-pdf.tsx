import 'server-only';

import {
  Document,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from '@react-pdf/renderer';

import {
  hasStructuredResume,
  SECTION_TITLES,
  type DocMeta,
  type RenderableContent,
} from './render-shared';

// react-pdf points are 72 per inch; Helvetica is a built-in face (no font
// files needed, which matters since fonts.googleapis.com is not reachable at
// build time).
const styles = StyleSheet.create({
  page: {
    paddingVertical: 54,
    paddingHorizontal: 60,
    fontFamily: 'Helvetica',
    fontSize: 10,
    lineHeight: 1.4,
    color: '#141414',
  },
  name: {
    textAlign: 'center',
    fontFamily: 'Helvetica-Bold',
    fontSize: 16,
    letterSpacing: 1,
    marginBottom: 10,
  },
  section: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    borderBottomWidth: 0.75,
    borderBottomColor: '#999999',
    paddingBottom: 2,
    marginTop: 12,
    marginBottom: 5,
  },
  para: { marginBottom: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  roleTitle: { fontFamily: 'Helvetica-Bold' },
  roleMeta: { fontFamily: 'Helvetica-Oblique', color: '#444444', marginBottom: 2 },
  bulletRow: { flexDirection: 'row', marginBottom: 1.5, paddingLeft: 8 },
  bulletDot: { width: 10 },
  bulletText: { flex: 1 },
  skillLabel: { fontFamily: 'Helvetica-Bold' },
  clPara: { marginBottom: 10, lineHeight: 1.5 },
});

function ResumeDoc({ content, meta }: { content: RenderableContent; meta: DocMeta }) {
  return (
    <Document>
      <Page size="LETTER" style={styles.page}>
        <Text style={styles.name}>{(meta.candidateName ?? 'Your Name').toUpperCase()}</Text>

        {content.summary ? (
          <View>
            <Text style={styles.section}>{SECTION_TITLES.summary}</Text>
            <Text style={styles.para}>{content.summary}</Text>
          </View>
        ) : null}

        {content.experience?.length ? (
          <View>
            <Text style={styles.section}>{SECTION_TITLES.experience}</Text>
            {content.experience.map((role, i) => (
              <View key={i} wrap={false} style={{ marginBottom: 6 }}>
                <View style={styles.row}>
                  <Text style={styles.roleTitle}>{role.role}</Text>
                  <Text>{role.dates}</Text>
                </View>
                <View style={styles.row}>
                  <Text style={styles.roleMeta}>{role.org}</Text>
                  <Text style={styles.roleMeta}>{role.location}</Text>
                </View>
                {role.bullets.map((b, j) => (
                  <View key={j} style={styles.bulletRow}>
                    <Text style={styles.bulletDot}>•</Text>
                    <Text style={styles.bulletText}>{b}</Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        ) : null}

        {content.education?.length ? (
          <View>
            <Text style={styles.section}>{SECTION_TITLES.education}</Text>
            {content.education.map((ed, i) => (
              <View key={i} style={styles.row}>
                <Text>
                  {ed.degree} · {ed.school}
                </Text>
                <Text>{ed.dates}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {content.skills?.length ? (
          <View>
            <Text style={styles.section}>{SECTION_TITLES.skills}</Text>
            {content.skills.map((group, i) => (
              <Text key={i} style={styles.para}>
                <Text style={styles.skillLabel}>{group.label}: </Text>
                {group.text}
              </Text>
            ))}
          </View>
        ) : null}
      </Page>
    </Document>
  );
}

function CoverLetterDoc({ content, meta }: { content: RenderableContent; meta: DocMeta }) {
  const text = content.body ?? content.raw ?? '';
  const blocks = text
    .split(/\n{2,}/)
    .map((b) => b.trim().replace(/\n/g, ' '))
    .filter(Boolean);
  return (
    <Document>
      <Page size="LETTER" style={styles.page}>
        <Text style={styles.name}>{(meta.candidateName ?? 'Your Name').toUpperCase()}</Text>
        {blocks.map((block, i) => (
          <Text key={i} style={styles.clPara}>
            {block}
          </Text>
        ))}
      </Page>
    </Document>
  );
}

/** Build a PDF document as a Buffer. */
export async function renderPdf(
  content: RenderableContent,
  meta: DocMeta,
): Promise<Buffer> {
  const element =
    meta.kind === 'cover_letter' || !hasStructuredResume(content) ? (
      <CoverLetterDoc content={content} meta={meta} />
    ) : (
      <ResumeDoc content={content} meta={meta} />
    );
  return renderToBuffer(element);
}
