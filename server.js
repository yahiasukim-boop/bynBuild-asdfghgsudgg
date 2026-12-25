require('dotenv').config();
const express = require('express');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'portal.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','teacher','student')), created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS content(id INTEGER PRIMARY KEY, type TEXT NOT NULL CHECK(type IN ('news','lesson','achievement','innovation')), title TEXT NOT NULL, body TEXT NOT NULL, category TEXT DEFAULT '', image TEXT DEFAULT '', created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(created_by) REFERENCES users(id));
CREATE TABLE IF NOT EXISTS quiz_results(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, quiz_title TEXT NOT NULL, score INTEGER NOT NULL, total INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id));
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, subject TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
`);
const adminEmail = process.env.ADMIN_EMAIL;
const adminPassword = process.env.ADMIN_PASSWORD;
if (adminEmail && adminPassword && !db.prepare('SELECT id FROM users WHERE role=?').get('admin')) {
  const hash = bcrypt.hashSync(adminPassword, 12);
  db.prepare('INSERT INTO users(name,email,password,role) VALUES(?,?,?,?)').run(process.env.ADMIN_NAME || 'مدير البوابة', adminEmail.toLowerCase(), hash, 'admin');
}
const count = db.prepare('SELECT COUNT(*) n FROM content').get().n;
if (!count) {
  const samples = [
    ['news','انطلاق بوابة طلائع الغد الذكية','مرحباً بكم في المنصة الرقمية لمدارس طلائع الغد الأهلية النموذجية. هذه مادة تجريبية قابلة للتعديل من لوحة الإدارة.','أخبار المدرسة',''],
    ['lesson','مهارات التعلم الرقمي','التعلم الرقمي يوظف الأدوات التقنية للوصول إلى المعرفة وتنظيمها ومشاركتها. اختر هدفاً واضحاً، وابحث في مصادر موثوقة، ثم لخّص ما تعلمته.','مهارات رقمية',''],
    ['achievement','نحو التميز والإبداع','هذا سجل تجريبي لعرض إنجازات المدرسة والطلاب. يمكن للإدارة استبداله بالجوائز والشهادات الرسمية.','إنجازات',''],
    ['innovation','مشروع الطالب المبتكر','مساحة تجريبية لعرض أفكار الطلاب ومشاريعهم العلمية والتقنية مع وصف وصورة عند توفرها.','ابتكار طلابي','']
  ];
  const insert = db.prepare('INSERT INTO content(type,title,body,category,image) VALUES(?,?,?,?,?)');
  const tx = db.transaction(rows => rows.forEach(r => insert.run(...r)));
  tx(samples);
}

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], fontSrc: ["'self'", 'https://fonts.gstatic.com'], imgSrc: ["'self'", 'data:', 'https:'], connectSrc: ["'self'"], objectSrc: ["'none'"], upgradeInsecureRequests: null } } }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(session({ store: new SQLiteStore({ db: 'sessions.sqlite', dir: dataDir }), secret: process.env.SESSION_SECRET || 'development-only-change-this-secret', resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 60 * 60 * 1000 } }));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false });
const aiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false });
app.use(express.static(path.join(__dirname, 'public')));
const safeUser = u => u && ({ id: u.id, name: u.name, email: u.email, role: u.role });
function requireAuth(req,res,next){ if(!req.session.user) return res.status(401).json({error:'يلزم تسجيل الدخول أولاً'}); next(); }
function requireStaff(req,res,next){ if(!req.session.user || !['admin','teacher'].includes(req.session.user.role)) return res.status(403).json({error:'هذه الخاصية مخصصة للإدارة والمعلمين'}); next(); }
function requireAdmin(req,res,next){ if(!req.session.user || req.session.user.role!=='admin') return res.status(403).json({error:'هذه الخاصية مخصصة لمدير البوابة'}); next(); }
function validText(v,max=4000){ return typeof v==='string' && v.trim().length>0 && v.length<=max; }

app.get('/api/config',(req,res)=>res.json({school:{name:'مدارس طلائع الغد الأهلية النموذجية',address:process.env.SCHOOL_ADDRESS||'الجراحي، محافظة الحديدة، اليمن',phone:process.env.SCHOOL_PHONE||'',email:process.env.SCHOOL_EMAIL||''},aiConfigured:Boolean(process.env.AI_API_KEY),user:safeUser(req.session.user)}));
app.get('/api/content',(req,res)=>{const type=req.query.type; const allowed=['news','lesson','achievement','innovation']; if(type&&!allowed.includes(type)) return res.status(400).json({error:'نوع المحتوى غير صحيح'}); const q='%'+String(req.query.q||'').slice(0,100)+'%'; const rows=db.prepare(`SELECT id,type,title,body,category,image,created_at FROM content WHERE (?='' OR type=?) AND (title LIKE ? OR body LIKE ? OR category LIKE ?) ORDER BY id DESC`).all(type||'',type||'',q,q,q); res.json(rows);});
app.post('/api/contact',rateLimit({windowMs:60*60*1000,limit:5}), (req,res)=>{const {name,email,subject,message}=req.body||{}; if(!validText(name,100)||!validText(email,160)||!/^\S+@\S+\.\S+$/.test(email)||!validText(subject,160)||!validText(message,3000)) return res.status(400).json({error:'يرجى تعبئة جميع الحقول بصورة صحيحة'}); db.prepare('INSERT INTO messages(name,email,subject,message) VALUES(?,?,?,?)').run(name.trim(),email.trim(),subject.trim(),message.trim()); res.json({message:'تم استلام رسالتك بنجاح. شكراً لتواصلك.'});});
app.post('/api/login',authLimiter,(req,res)=>{const {email,password}=req.body||{}; if(!validText(email,160)||!validText(password,200)) return res.status(400).json({error:'أدخل البريد الإلكتروني وكلمة المرور'}); const u=db.prepare('SELECT * FROM users WHERE email=?').get(email.trim().toLowerCase()); if(!u||!bcrypt.compareSync(password,u.password)) return res.status(401).json({error:'بيانات الدخول غير صحيحة'}); req.session.user=safeUser(u); res.json({user:req.session.user});});
app.post('/api/logout',(req,res)=>req.session.destroy(()=>res.json({message:'تم تسجيل الخروج'})));
app.get('/api/me',(req,res)=>res.json({user:safeUser(req.session.user)}));
app.post('/api/users',requireAdmin,(req,res)=>{const {name,email,password,role}=req.body||{}; if(!validText(name,100)||!validText(email,160)||!/^\S+@\S+\.\S+$/.test(email)||!validText(password,200)||password.length<10||!['teacher','student'].includes(role)) return res.status(400).json({error:'تحقق من البيانات. كلمة المرور يجب ألا تقل عن 10 أحرف'}); try{const info=db.prepare('INSERT INTO users(name,email,password,role) VALUES(?,?,?,?)').run(name.trim(),email.trim().toLowerCase(),bcrypt.hashSync(password,12),role); res.json({user:{id:info.lastInsertRowid,name,email,role}});}catch(e){res.status(409).json({error:'هذا البريد مسجل مسبقاً'});}});
app.get('/api/users',requireAdmin,(req,res)=>res.json(db.prepare('SELECT id,name,email,role,created_at FROM users ORDER BY id DESC').all()));
app.post('/api/content',requireStaff,(req,res)=>{const {type,title,body,category='',image=''}=req.body||{}; if(!['news','lesson','achievement','innovation'].includes(type)||!validText(title,180)||!validText(body,6000)||!validText(category,100)&&category!==''||typeof image!=='string'||image.length>1000) return res.status(400).json({error:'تحقق من بيانات المحتوى'}); const info=db.prepare('INSERT INTO content(type,title,body,category,image,created_by) VALUES(?,?,?,?,?,?)').run(type,title.trim(),body.trim(),category,image,req.session.user.id); res.json({id:info.lastInsertRowid,message:'تم نشر المحتوى'});});
app.put('/api/content/:id',requireStaff,(req,res)=>{const {type,title,body,category='',image=''}=req.body||{}; if(!['news','lesson','achievement','innovation'].includes(type)||!validText(title,180)||!validText(body,6000)||typeof category!=='string'||category.length>100||typeof image!=='string'||image.length>1000) return res.status(400).json({error:'تحقق من بيانات المحتوى'}); const r=db.prepare('UPDATE content SET type=?,title=?,body=?,category=?,image=? WHERE id=?').run(type,title.trim(),body.trim(),category,image,Number(req.params.id)); if(!r.changes)return res.status(404).json({error:'المحتوى غير موجود'}); res.json({message:'تم تحديث المحتوى'});});
app.delete('/api/content/:id',requireStaff,(req,res)=>{const r=db.prepare('DELETE FROM content WHERE id=?').run(Number(req.params.id)); if(!r.changes)return res.status(404).json({error:'المحتوى غير موجود'}); res.json({message:'تم حذف المحتوى'});});
app.get('/api/messages',requireStaff,(req,res)=>res.json(db.prepare('SELECT id,name,email,subject,message,created_at FROM messages ORDER BY id DESC LIMIT 100').all()));
const quiz={title:'اختبار الثقافة الرقمية',questions:[{q:'ما المقصود بالتعلم الرقمي؟',options:['التعلم باستخدام التقنيات والأدوات الرقمية','الابتعاد عن مصادر المعرفة','حفظ المعلومات دون فهم'],answer:0},{q:'أي المصادر أكثر موثوقية؟',options:['رسالة مجهولة','موقع رسمي أو مصدر علمي موثوق','منشور بلا مصدر'],answer:1},{q:'ما السلوك الصحيح عند استخدام الإنترنت؟',options:['مشاركة كلمة المرور','نشر بيانات الآخرين','حماية البيانات والتحقق من المعلومات'],answer:2}]};
app.get('/api/quiz',(req,res)=>res.json({title:quiz.title,questions:quiz.questions.map(({q,options})=>({q,options}))}));
app.post('/api/quiz/submit',requireAuth,(req,res)=>{const answers=req.body?.answers; if(!Array.isArray(answers)||answers.length!==quiz.questions.length||answers.some(a=>!Number.isInteger(a)||a<0||a>2))return res.status(400).json({error:'إجابات الاختبار غير مكتملة'}); const score=answers.reduce((s,a,i)=>s+(a===quiz.questions[i].answer?1:0),0); db.prepare('INSERT INTO quiz_results(user_id,quiz_title,score,total) VALUES(?,?,?,?)').run(req.session.user.id,quiz.title,score,quiz.questions.length); res.json({score,total:quiz.questions.length,percentage:Math.round(score/quiz.questions.length*100)});});
app.get('/api/results',requireAuth,(req,res)=>{const rows=req.session.user.role==='admin'||req.session.user.role==='teacher'?db.prepare('SELECT r.id,u.name,r.quiz_title,r.score,r.total,r.created_at FROM quiz_results r JOIN users u ON u.id=r.user_id ORDER BY r.id DESC LIMIT 100').all():db.prepare('SELECT id,quiz_title,score,total,created_at FROM quiz_results WHERE user_id=? ORDER BY id DESC').all(req.session.user.id);res.json(rows);});
app.post('/api/assistant',aiLimiter,async(req,res)=>{const question=String(req.body?.message||'').trim(); if(!question||question.length>1500)return res.status(400).json({error:'اكتب سؤالك (حتى 1500 حرف)'}); if(!process.env.AI_API_KEY)return res.status(503).json({error:'المساعد الذكي غير مفعّل بعد. على مدير البوابة إضافة AI_API_KEY في إعدادات الخادم لربط نموذج حقيقي.'}); try{const base=(process.env.AI_BASE_URL||'https://api.openai.com/v1').replace(/\/$/,''); const response=await fetch(base+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+process.env.AI_API_KEY},body:JSON.stringify({model:process.env.AI_MODEL||'gpt-4o-mini',messages:[{role:'system',content:'أنت مساعد طلائع الغد، مساعد تعليمي عربي لمدارس طلائع الغد الأهلية النموذجية في الجراحي بمحافظة الحديدة. أجب بالعربية بوضوح وبأسلوب مناسب للطلاب. لا تخترع معلومات إدارية غير متاحة؛ وجّه السائل إلى التواصل مع المدرسة عند الحاجة.'},{role:'user',content:question}],temperature:0.5})}); const data=await response.json(); if(!response.ok)throw new Error(data.error?.message||'تعذر الاتصال بمزود الذكاء الاصطناعي'); res.json({answer:data.choices?.[0]?.message?.content||'لم يصل رد من النموذج.'});}catch(e){res.status(502).json({error:'تعذر الحصول على رد من المساعد حالياً. '+e.message});}});
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.listen(PORT,()=>console.log(`Today Pioneers portal running on http://localhost:${PORT}`));
