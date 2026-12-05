-- شاشة العاملين (طلب أحمد 5 ديسمبر): بيانات الدليل الناقصة على staff_members.
-- التليفون شخصي (بيتمسح عند إخفاء الهوية)، والوظيفة وتاريخ التعيين بيانات عمل عادية.
ALTER TABLE staff_members ADD COLUMN phone TEXT CHECK(phone IS NULL OR (length(phone) BETWEEN 5 AND 32 AND trim(phone)=phone));
ALTER TABLE staff_members ADD COLUMN job_title TEXT CHECK(job_title IS NULL OR (length(job_title) BETWEEN 1 AND 80 AND trim(job_title)=job_title));
ALTER TABLE staff_members ADD COLUMN hire_date TEXT CHECK(hire_date IS NULL OR (hire_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(hire_date)=hire_date));
