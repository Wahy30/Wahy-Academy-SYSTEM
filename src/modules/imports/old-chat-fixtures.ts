// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// No AI/network access. Synthetic-only corpus; NANP 555-0100 through 555-0199 are fictional numbers.
export const FAKE_CHAT_COUNT=1800, OLD_CHAT_BATCH_LIMIT=10;
export type ChatCategory='schedule_interest'|'price_question'|'no_reply'|'opt_out';
export interface ChatClassification { category:ChatCategory; priority:'hot'|'warm'|'cold' }
export interface ClassifierPort { classify(rawText:string):Promise<ChatClassification> }
export const fakeClassifier:ClassifierPort={async classify(rawText){
  if(rawText.includes('ماتتواصلوش'))return {category:'opt_out',priority:'cold'};
  if(rawText.includes('ميعاد'))return {category:'schedule_interest',priority:'hot'};
  if(rawText.includes('السعر'))return {category:'price_question',priority:'warm'};
  return {category:'no_reply',priority:'cold'};
}};
const areas=['212','310','312','415','617','202','305','404','214','602','303','206','718','516','408','713','702','215'];
const names=['أم مريم','أبو يوسف','أم سارة','أبو ياسين','أم نور','أبو عمر','أم سلمى','أبو حمزة'];
const scripts=[
  'السلام عليكم، عايزين نحجز تجربة قرآن.\nوعليكم السلام، يناسبكم ميعاد بعد المدرسة؟\nأيوه يوم السبت.',
  'ممكن أعرف ميعاد تجربة تجويد؟\nمناسب بعد العصر عندنا.',
  'السلام عليكم، السعر كام لحصتين في الأسبوع؟\nممكن تفاصيل الباقات؟',
  'أهلا، ممكن معلومات عن التحفيظ؟\nوعليكم السلام، حضرتك في أي توقيت؟',
  'شكرًا، ماتتواصلوش معانا تاني لو سمحتوا.',
  'ابني بيقرأ عربي بس محتاج مراجعة. السعر كام؟',
  'ممكن ميعاد تجربة يوم الجمعة بعد المدرسة؟',
  'السلام عليكم، مهتمة بتعليم القرآن أونلاين.'
];
export function fakeChat(index:number){
  if(!Number.isSafeInteger(index)||index<0||index>=FAKE_CHAT_COUNT)throw new Error('invalid synthetic index');
  const identity=index%10===1?index-1:index, area=areas[Math.floor(identity/100)]!, last=String(100+identity%100).padStart(4,'0');
  const phone=index%10===1?'1'+area+'555'+last:'+1 ('+area+') 555-'+last;
  return {external_id:'fake-chat-v1-'+String(index).padStart(4,'0'),phone,parent_name:names[identity%names.length]!+' (تجريبي)',raw_text:scripts[index%scripts.length]!};
}
