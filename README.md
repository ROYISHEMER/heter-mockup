# Heter · Mockup

Mockup אינטראקטיבי למשימת בית: רכש חומרים מסוכנים במוסד אקדמי, מעל Oracle Fusion.

- `docs/DEMO_SCRIPT.md`: תסריט ההדגמה
- `docs/ASSUMPTIONS.md`: הנחות, שאלות פתוחות ומה מדומה
- `src/engine/`: מנוע הכללים (אמיתי, עם בדיקות) והדמיית ההעברה ל-Oracle
- `src/data/seed.js`: נתוני דוגמה בדויים
- `src/screens/`: ששת המסכים
- `public/samples/`: הצעת המחיר לדוגמה כ-PDF וכ-Excel, לגרירה למסך ההעלאה
- `scripts/`: יצירת קובצי הדוגמה מתוך אותם נתונים שהמסכים מציגים

## הרצה

```bash
npm install
npm run dev
npm test
```

"בקרת הדגמה" בכותרת: שני תרחישי שגיאה (דרישה שנכנסה בינתיים, Oracle לא זמינה) ואיפוס.
