import assert from 'assert';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';

async function runAcceptanceSuite() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'krr-global-test-'));
  const origCwd = process.cwd();
  process.chdir(tempRoot);

  const { db, initializeDatabase } = await import(path.join(origCwd, 'server/db.ts'));
  const { hashToken } = await import(path.join(origCwd, 'server/security.ts'));
  const { authAndSchoolsRouter } = await import(path.join(origCwd, 'server/routes/authAndSchools.ts'));
  const { admissionsAndAcademicsRouter } = await import(path.join(origCwd, 'server/routes/admissionsAndAcademics.ts'));
  const { paymentsAndReceiptsRouter } = await import(path.join(origCwd, 'server/routes/paymentsAndReceipts.ts'));
  const { academicAndConfigRouter, getDefaultPublicPagesForSchool } = await import(path.join(origCwd, 'server/routes/academicAndConfig.ts'));
  const { curriculumAndTradesRouter } = await import(path.join(origCwd, 'server/routes/curriculumAndTrades.ts'));
  const { reportCardScannerRouter } = await import(path.join(origCwd, 'server/routes/reportCardScanner.ts'));
  const { operationsAndPortalRouter } = await import(path.join(origCwd, 'server/routes/operationsAndPortal.ts'));
  const { saasControlRouter } = await import(path.join(origCwd, 'server/routes/saasControl.ts'));
  const { teacherPortalRouter } = await import(path.join(origCwd, 'server/routes/teacherPortal.ts'));
  const { developerApiRouter } = await import(path.join(origCwd, 'server/routes/developerApi.ts'));
  const { wordpressBridgeRouter } = await import(path.join(origCwd, 'server/routes/wordpressBridge.ts'));

  initializeDatabase();

  const app = express();
  app.use(express.json());
  app.use('/api', authAndSchoolsRouter);
  app.use('/api', admissionsAndAcademicsRouter);
  app.use('/api', paymentsAndReceiptsRouter);
  app.use('/api', academicAndConfigRouter);
  app.use('/api', curriculumAndTradesRouter);
  app.use('/api', reportCardScannerRouter);
  app.use('/api', operationsAndPortalRouter);
  app.use('/api', saasControlRouter);
  app.use('/api', teacherPortalRouter);
  app.use('/api', developerApiRouter);
  app.use('/api', wordpressBridgeRouter);

  const server = app.listen(0);
  const addr = server.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}/api`;

  async function req(url: string, opts: RequestInit = {}) {
    const r = await fetch(`${base}${url}`, opts);
    const text = await r.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text);
    } catch {
      // binary/csv
    }
    return { status: r.status, json, text, headers: r.headers };
  }

  try {
    // 0. Enforce strict Super Admin allowlist (only kreboy603@gmail.com, archinova360@gmail.com, madeccco@gmail.com)
    for (const badEmail of ['superadmin@krrglobal.test', 'kreboya603@gmail.com']) {
      const deniedSetup = await req('/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Unauthorized Claim',
          email: badEmail,
          phone: '+237670000001',
          password: 'SuperPassword123!',
        }),
      });
      assert.strictEqual(deniedSetup.status, 403, `Unauthorized Super Admin email ${badEmail} must be rejected with 403`);
    }

    const setupRes = await req('/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Platform Super Admin',
        email: 'madeccco@gmail.com',
        phone: '+237670000000',
        password: 'SuperPassword123!',
      }),
    });
    assert.strictEqual(setupRes.status, 201, 'Authorized initial Super Admin setup failed');
    const superToken = String(setupRes.json.token);

    // Unauthenticated /auth/setup must be locked even for another allowlisted email once claimed
    const lockedSecondClaim = await req('/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Second Claim Without Auth',
        email: 'archinova360@gmail.com',
        phone: '+237670000002',
        password: 'SuperPassword123!',
      }),
    });
    assert.strictEqual(lockedSecondClaim.status, 403, 'Unauthenticated /auth/setup must lock after first authorized claim');

    // Authenticated Super Admin provisioning must reject non-allowlisted emails and permit allowlisted ones
    const badGrant = await req('/saas/super-admins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({
        fullName: 'Non Allowlisted Admin',
        email: 'hacker@test.com',
        phone: '+237670000003',
        password: 'SuperPassword123!',
      }),
    });
    assert.strictEqual(badGrant.status, 403, 'Non-allowlisted email must be rejected on POST /api/saas/super-admins');

    const goodGrant = await req('/saas/super-admins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({
        fullName: 'Second Authorized Admin',
        email: 'kreboy603@gmail.com',
        phone: '+237670000004',
        password: 'SuperPassword123!',
      }),
    });
    assert.strictEqual(goodGrant.status, 201, 'Allowlisted email must succeed on POST /api/saas/super-admins');

    const blockedPubReg = await req('/auth/register-school', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schoolName: 'Unapproved Bypass School',
        ownerName: 'Hack Owner',
        ownerEmail: 'bypass@hack.test',
        password: 'Password123!',
      }),
    });
    assert.strictEqual(
      blockedPubReg.status,
      403,
      'Unauthenticated POST /auth/register-school must be blocked; schools require Super Admin payment verification'
    );

    // 1. Register School A & School B via authenticated Super Admin provisioning
    const sA = await req('/auth/register-school', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({
        schoolName: 'Horizon Bilingual College',
        country: 'CM',
        currency: 'XAF',
        city: 'Douala',
        ownerName: 'Principal Alice',
        ownerEmail: 'alice@horizon.test',
        ownerPhone: '+237670000001',
        password: 'Password123!',
      }),
    });
    assert.strictEqual(sA.status, 201, 'School A registration failed');
    const tokenA = String(sA.json.token);

    const sB = await req('/auth/register-school', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({
        schoolName: 'Apex Lycee',
        country: 'CM',
        currency: 'XAF',
        city: 'Yaounde',
        ownerName: 'Principal Bob',
        ownerEmail: 'bob@apex.test',
        ownerPhone: '+237670000002',
        password: 'Password123!',
      }),
    });
    assert.strictEqual(sB.status, 201, 'School B registration failed');
    const tokenB = String(sB.json.token);
    const schoolAId = (sA.json.school as { id: number }).id;

    // 1b. Verify complete Cameroon class levels (Year 1-7, Form 1-Upper Sixth, plus Francophone Technical & General) seed automatically on school creation
    const initialStructA = await req('/school/academic-structure', { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.strictEqual(initialStructA.status, 200);
    const initialClassesA = initialStructA.json.classes as Array<{
      name: string;
      education_system: string;
      pathway_type: string;
    }>;
    for (const lvl of ['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5', 'Year 6', 'Year 7']) {
      assert(
        initialClassesA.some((c) => c.name === lvl && c.education_system === 'ANGLOPHONE' && c.pathway_type === 'TECHNICAL'),
        `New school must automatically include Anglophone Technical ${lvl}`
      );
    }
    for (const lvl of ['Form 1', 'Form 2', 'Form 3', 'Form 4', 'Form 5', 'Lower Sixth', 'Upper Sixth']) {
      assert(
        initialClassesA.some((c) => c.name === lvl && c.education_system === 'ANGLOPHONE' && c.pathway_type === 'GENERAL'),
        `New school must automatically include Anglophone General ${lvl}`
      );
    }
    assert(
      initialClassesA.some((c) => c.name === '6ème' && c.education_system === 'FRANCOPHONE' && c.pathway_type === 'GENERAL'),
      'New school must automatically include Francophone General classes'
    );
    assert(
      initialClassesA.some((c) => c.name === 'Première Année' && c.education_system === 'FRANCOPHONE' && c.pathway_type === 'TECHNICAL'),
      'New school must automatically include Francophone Technical classes'
    );

    // 2. Configure School A MTN MoMo
    const momoRes = await req('/school/payment-accounts', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        method: 'MTN_MOMO',
        accountHolderName: 'Horizon Bilingual College',
        phoneNumber: '+237677112233',
        instructions: 'Send exact fee amount.',
        isActive: true,
      }),
    });
    assert.strictEqual(momoRes.status, 200);

    // Create a Teacher in School A to test RBAC payment confirmation block
    const teacherRes = await req('/school/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        fullName: 'Teacher Marc',
        email: 'marc@horizon.test',
        role: 'teacher',
        password: 'Password123!',
      }),
    });
    assert.strictEqual(teacherRes.status, 201);
    const teacherLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'marc@horizon.test', password: 'Password123!' }),
    });
    const teacherToken = String(teacherLogin.json.token);

    // 3. Register Parent under School A
    const pReg = await req('/auth/register-parent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schoolId: schoolAId,
        fullName: 'Parent Jean',
        email: 'jean@parent.test',
        phone: '+237690112233',
        password: 'Password123!',
      }),
    });
    assert.strictEqual(pReg.status, 201);
    const parentToken = String(pReg.json.token);

    // 4. Save draft then submit child admission
    const draft = await req('/admissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${parentToken}` },
      body: JSON.stringify({ studentFullName: 'Clara Jean', submitNow: false }),
    });
    assert.strictEqual(draft.status, 201);
    assert.strictEqual(draft.json.status, 'DRAFT');

    const admId = Number(draft.json.id);
    const subAdm = await req(`/admissions/${admId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${parentToken}` },
      body: JSON.stringify({ submitNow: true }),
    });
    assert.strictEqual(subAdm.json.status, 'SUBMITTED');

    // Approve admission
    const cfg = await req('/school/academics-config', { headers: { Authorization: `Bearer ${tokenA}` } });
    const firstClassId = (cfg.json.classes as Array<{ id: number }>)[0].id;
    const approve = await req(`/admissions/${admId}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ action: 'APPROVE', assignedClassId: firstClassId }),
    });
    assert.strictEqual(approve.status, 200);
    const studentId = Number(approve.json.studentId);

    // Cross-tenant isolation check
    const crossTenant = await req(`/students/${studentId}/academics`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.strictEqual(crossTenant.status, 404, 'Cross-tenant access must be isolated');

    // Activate installment plan on first invoice
    const invRes = await req('/invoices', { headers: { Authorization: `Bearer ${parentToken}` } });
    const invoices = invRes.json.invoices as Array<{ id: number; total_amount: number }>;
    assert(invoices.length > 0, 'Invoices should be auto-generated on enrollment');
    const invoiceId = invoices[0].id;

    const polRes = await req('/installments/policies', { headers: { Authorization: `Bearer ${parentToken}` } });
    const policies = polRes.json.policies as Array<{ id: number }>;
    const planRes = await req('/installments/plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${parentToken}` },
      body: JSON.stringify({ invoiceId, policyId: policies[0].id }),
    });
    assert.strictEqual(planRes.status, 201);

    // 5. Reject disguised fake PDF upload (magic byte check)
    const badForm = new FormData();
    badForm.append('studentId', String(studentId));
    badForm.append('invoiceId', String(invoiceId));
    badForm.append('paymentMethod', 'MTN_MOMO');
    badForm.append('amountSubmitted', '15000');
    badForm.append('senderNumber', '+237677009900');
    badForm.append('transactionRef', 'TX-FAKE-FILE');
    badForm.append('transactionDate', '2026-12-09');
    badForm.append('proof', new Blob(['NOT_A_REAL_PDF'], { type: 'application/pdf' }), 'fake.pdf');
    const badUpload = await fetch(`${base}/payments/submissions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${parentToken}` },
      body: badForm,
    });
    assert.strictEqual(badUpload.status, 400, 'Disguised file upload must be rejected');

    // 6. Valid PNG payment proof upload -> PENDING_ADMINISTRATOR_VERIFICATION
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const goodForm = new FormData();
    goodForm.append('studentId', String(studentId));
    goodForm.append('invoiceId', String(invoiceId));
    goodForm.append('paymentMethod', 'MTN_MOMO');
    goodForm.append('amountSubmitted', '15000');
    goodForm.append('senderNumber', '+237677009900');
    goodForm.append('transactionRef', 'MP261209.TEST.001');
    goodForm.append('transactionDate', '2026-12-09');
    goodForm.append('proof', new Blob([validPng], { type: 'image/png' }), 'momo.png');
    const goodUpload = await fetch(`${base}/payments/submissions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${parentToken}` },
      body: goodForm,
    });
    assert.strictEqual(goodUpload.status, 201);
    const subJson = (await goodUpload.json()) as { id: number; status: string };
    assert.strictEqual(subJson.status, 'PENDING_ADMINISTRATOR_VERIFICATION');

    // Verify pending submission did NOT increase confirmed revenue or reduce outstanding balance
    const dashBefore = await req('/finance/dashboard', { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.strictEqual(
      (dashBefore.json.revenue as { total_confirmed_revenue: number }).total_confirmed_revenue,
      0,
      'Pending submission must NOT increase confirmed revenue'
    );
    const invBefore = await req('/invoices', { headers: { Authorization: `Bearer ${parentToken}` } });
    assert.strictEqual(
      (invBefore.json.summary as { confirmedPaid: number }).confirmedPaid,
      0,
      'Pending submission must NOT increase confirmed paid'
    );
    const recBefore = await req('/receipts', { headers: { Authorization: `Bearer ${parentToken}` } });
    assert.strictEqual((recBefore.json.receipts as unknown[]).length, 0, 'No receipt before confirmation');

    // 7. Teacher RBAC must NOT confirm payments
    const teacherAttempt = await req(`/payments/submissions/${subJson.id}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({ action: 'CONFIRM' }),
    });
    assert.strictEqual(teacherAttempt.status, 403, 'Teacher must be blocked from confirming payment');

    // 8. Authorized Administrator confirms payment -> Ledger + Immediate PDF Receipt + QR verification
    const confirmRes = await req(`/payments/submissions/${subJson.id}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ action: 'CONFIRM' }),
    });
    assert.strictEqual(confirmRes.status, 200);
    const verificationCode = String(confirmRes.json.verificationCode);
    const receiptId = Number(confirmRes.json.receiptId);

    // Check confirmed revenue updated & receipt PDF immediately downloadable
    const dashAfter = await req('/finance/dashboard', { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.strictEqual(
      (dashAfter.json.revenue as { total_confirmed_revenue: number }).total_confirmed_revenue,
      15000,
      'Confirmed revenue must equal 15000'
    );
    const pdfResp = await fetch(`${base}/receipts/${receiptId}/pdf`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.strictEqual(pdfResp.status, 200);
    assert.strictEqual(pdfResp.headers.get('content-type'), 'application/pdf');

    // Check duplicate transaction reference rejection
    const dupForm = new FormData();
    dupForm.append('studentId', String(studentId));
    dupForm.append('invoiceId', String(invoiceId));
    dupForm.append('paymentMethod', 'MTN_MOMO');
    dupForm.append('amountSubmitted', '15000');
    dupForm.append('senderNumber', '+237677009900');
    dupForm.append('transactionRef', 'MP261209.TEST.001');
    dupForm.append('transactionDate', '2026-12-09');
    dupForm.append('proof', new Blob([validPng], { type: 'image/png' }), 'momo2.png');
    const dupUpload = await fetch(`${base}/payments/submissions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${parentToken}` },
      body: dupForm,
    });
    assert.strictEqual(dupUpload.status, 409, 'Duplicate confirmed transaction ref must be blocked');

    // Check rejected submission generates NO paid receipt
    const rejForm = new FormData();
    rejForm.append('studentId', String(studentId));
    rejForm.append('invoiceId', String(invoiceId));
    rejForm.append('paymentMethod', 'MTN_MOMO');
    rejForm.append('amountSubmitted', '5000');
    rejForm.append('senderNumber', '+237677009900');
    rejForm.append('transactionRef', 'MP261209.TEST.REJ');
    rejForm.append('transactionDate', '2026-12-09');
    rejForm.append('proof', new Blob([validPng], { type: 'image/png' }), 'momo3.png');
    const rejSub = await fetch(`${base}/payments/submissions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${parentToken}` },
      body: rejForm,
    });
    const rejSubJson = (await rejSub.json()) as { id: number };
    const rejAction = await req(`/payments/submissions/${rejSubJson.id}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ action: 'REJECT', reasonOrNote: 'No funds received in MoMo ledger' }),
    });
    assert.strictEqual(rejAction.status, 200);
    const recAfterRej = await req('/receipts', { headers: { Authorization: `Bearer ${parentToken}` } });
    assert.strictEqual((recAfterRej.json.receipts as unknown[]).length, 1, 'Rejected submission must not generate receipt');

    // Check public QR verification endpoint
    const verifyPublic = await req(`/public/verify-receipt/${verificationCode}`);
    assert.strictEqual(verifyPublic.status, 200);
    assert.strictEqual(verifyPublic.json.verified, true);

    // 9. Direct Student Enrollment & Batch Enrollment
    const teacherParentsBlock = await req('/parents', { headers: { Authorization: `Bearer ${teacherToken}` } });
    assert.strictEqual(teacherParentsBlock.status, 403, 'Teachers must not access full parent directory endpoint');

    const parentsList = await req('/parents', { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.strictEqual(parentsList.status, 200);
    const parentJeanId = (parentsList.json.parents as Array<{ id: number; email: string }>).find(
      (p) => p.email === 'jean@parent.test'
    )?.id;
    assert(parentJeanId, 'Registered parent should appear in /api/parents');

    // Direct enrollment creating a brand-new parent portal account
    const directNew = await req('/students/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        studentFullName: 'Samuel Tchoupo',
        classId: firstClassId,
        dateOfBirth: '2014-05-12',
        gender: 'Male',
        parentFullName: 'Marie Tchoupo',
        parentEmail: 'marie.tchoupo@parent.test',
        parentPhone: '+237677445566',
        parentPassword: 'Password123!',
      }),
    });
    assert.strictEqual(directNew.status, 201, 'Direct student enrollment with new parent should succeed');
    assert.strictEqual(directNew.json.parentCreated, true);
    assert((directNew.json.invoiceCount as number) > 0, 'Direct enrollment should generate mandatory invoices');

    // Verify new parent can sign in and see their enrolled child + invoices
    const marieLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'marie.tchoupo@parent.test', password: 'Password123!' }),
    });
    assert.strictEqual(marieLogin.status, 200);
    const marieToken = String(marieLogin.json.token);
    const marieInv = await req('/invoices', { headers: { Authorization: `Bearer ${marieToken}` } });
    assert((marieInv.json.invoices as unknown[]).length > 0, 'Directly enrolled student parent should see invoices');

    // Direct enrollment linking to an existing parent
    const directExisting = await req('/students/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        studentFullName: 'Lucas Jean',
        classId: firstClassId,
        existingParentId: parentJeanId,
      }),
    });
    assert.strictEqual(directExisting.status, 201);
    assert.strictEqual(directExisting.json.parentCreated, false);

    // Batch enrollment with two siblings sharing one new parent email
    const batchOk = await req('/students/enroll-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        entries: [
          {
            studentFullName: 'Amina Bello',
            classId: firstClassId,
            parentFullName: 'Ibrahim Bello',
            parentEmail: 'ibrahim@parent.test',
            parentPhone: '+237677889900',
            parentPassword: 'Password123!',
          },
          {
            studentFullName: 'Yusuf Bello',
            classId: firstClassId,
            parentFullName: 'Ibrahim Bello',
            parentEmail: 'ibrahim@parent.test',
            parentPhone: '+237677889900',
            parentPassword: 'Password123!',
          },
        ],
      }),
    });
    assert.strictEqual(batchOk.status, 201);
    assert.strictEqual(batchOk.json.enrolledCount, 2, 'Batch enrollment should enroll both siblings atomically');

    // Batch atomic rollback if any row collides with another school or staff email
    const countBeforeFail = ((await req('/students', { headers: { Authorization: `Bearer ${tokenA}` } })).json.students as unknown[])
      .length;
    const batchFail = await req('/students/enroll-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        entries: [
          {
            studentFullName: 'Rollback Check Student',
            classId: firstClassId,
            parentFullName: 'Valid Temp Parent',
            parentEmail: 'temp.valid@parent.test',
            parentPassword: 'Password123!',
          },
          {
            studentFullName: 'Conflict Student',
            classId: firstClassId,
            parentFullName: 'Principal Bob',
            parentEmail: 'bob@apex.test',
            parentPassword: 'Password123!',
          },
        ],
      }),
    });
    assert.strictEqual(batchFail.status, 409, 'Cross-tenant email conflict must fail the batch');
    const countAfterFail = ((await req('/students', { headers: { Authorization: `Bearer ${tokenA}` } })).json.students as unknown[])
      .length;
    assert.strictEqual(countAfterFail, countBeforeFail, 'Failed batch must roll back earlier rows atomically');

    // 10. Section 16: Multi-System Cameroonian Academic Structure (Anglophone + Francophone General & Technical)
    const seedAngTech = await req('/school/pathways/preset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ presetKey: 'ANGLOPHONE_TECHNICAL' }),
    });
    assert.strictEqual(seedAngTech.status, 201);

    const seedFrTech = await req('/school/pathways/preset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ presetKey: 'FRANCOPHONE_TECHNICAL' }),
    });
    assert.strictEqual(seedFrTech.status, 201);

    const seedFrGen = await req('/school/pathways/preset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ presetKey: 'FRANCOPHONE_GENERAL' }),
    });
    assert.strictEqual(seedFrGen.status, 201);

    const structRes = await req('/school/academic-structure', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(structRes.status, 200);
    const allClasses = structRes.json.classes as Array<{
      id: number;
      name: string;
      education_system: string;
      pathway_type: string;
      is_active: number;
    }>;
    assert(
      allClasses.some((c) => c.name === 'Year 7' && c.education_system === 'ANGLOPHONE' && c.pathway_type === 'TECHNICAL'),
      'Anglophone Technical Year 1-7 must be supported'
    );
    assert(
      allClasses.some((c) => c.name === 'Première Année de Probatoire' && c.education_system === 'FRANCOPHONE' && c.pathway_type === 'TECHNICAL'),
      'Francophone Technical classes must preserve authentic names without forced 1:1 equivalence'
    );
    assert(
      allClasses.some((c) => c.name === '6ème' && c.education_system === 'FRANCOPHONE' && c.pathway_type === 'GENERAL'),
      'Francophone General classes must be supported'
    );

    // Block deletion of class with enrolled students (409), allow safe deactivation instead
    const delEnrolledClass = await req(`/school/classes/${firstClassId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(delEnrolledClass.status, 409, 'Deleting a class with enrolled students must be blocked');

    const unusedClass = allClasses.find((c) => c.name === 'Year 7');
    assert(unusedClass);
    const deactUnused = await req(`/school/classes/${unusedClass.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ isActive: false, capacity: 45 }),
    });
    assert.strictEqual(deactUnused.status, 200);

    // 11. Sections 17-18: Dynamic Multi-Class Fees, Optional Fees, Snapshot Protection & Adjustments
    const cfgLatest = await req('/school/academics-config', { headers: { Authorization: `Bearer ${tokenA}` } });
    const yearId = (cfgLatest.json.academicYears as Array<{ id: number }>)[0].id;
    const year1Tech = allClasses.find((c) => c.name === 'Year 1' && c.education_system === 'ANGLOPHONE')!;

    // Add mandatory workshop fee targeting Year 1 Technical AND optional Transport fee
    const workshopFeeRes = await req('/school/fee-structures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        academicYearId: yearId,
        classIds: [year1Tech.id],
        category: 'PRACTICAL_WORKSHOP',
        title: 'Technical Workshop Levy',
        amount: 25000,
        dueDate: '2026-12-31',
        isMandatory: true,
      }),
    });
    assert.strictEqual(workshopFeeRes.status, 201);
    const workshopFeeId = Number(workshopFeeRes.json.id);

    const optFeeRes = await req('/school/fee-structures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        academicYearId: yearId,
        classId: year1Tech.id,
        category: 'TRANSPORT',
        title: 'Optional School Bus',
        amount: 40000,
        dueDate: '2026-12-31',
        isMandatory: false,
      }),
    });
    assert.strictEqual(optFeeRes.status, 201);

    // Enroll student into Year 1 Technical -> snapshot locks current fees, optional fee NOT auto-billed
    const techEnroll = await req('/students/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        studentFullName: 'Etienne Technical',
        classId: year1Tech.id,
        studentCategory: 'NEW',
        parentFullName: 'Paul Technical',
        parentEmail: 'paul.tech@parent.test',
        parentPhone: '+237677554433',
        parentPassword: 'Password123!',
      }),
    });
    assert.strictEqual(techEnroll.status, 201);
    const techStudentId = Number(techEnroll.json.studentId);
    const billedBeforeEdit = Number(techEnroll.json.totalBilled);

    // Edit Workshop fee upward for future enrollments -> existing student snapshot & total must stay unchanged!
    const editWorkshop = await req(`/school/fee-structures/${workshopFeeId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ amount: 35000, title: 'Technical Workshop Levy (Updated)' }),
    });
    assert.strictEqual(editWorkshop.status, 200);

    const snapCheck = await req(`/students/${techStudentId}/fee-snapshot`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(snapCheck.status, 200);
    const snapshots = snapCheck.json.snapshots as Array<{ total_billed: number; fee_items_json: string }>;
    assert.strictEqual(snapshots[0].total_billed, billedBeforeEdit, 'Future fee edit must NOT alter historical student fee snapshot');
    assert(!snapshots[0].fee_items_json.includes('Optional School Bus'), 'Optional fees must NOT be auto-billed');

    // Fee adjustment requires reason (400 if blank, 201 when reason provided)
    const techStudentInv = await req('/invoices', { headers: { Authorization: `Bearer ${tokenA}` } });
    const etienneInv = (techStudentInv.json.invoices as Array<{ id: number; student_id: number; total_amount: number }>).find(
      (i) => i.student_id === techStudentId
    )!;
    const adjFail = await req('/school/fee-adjustments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ studentId: techStudentId, invoiceId: etienneInv.id, adjustmentType: 'DISCOUNT', amountDelta: 5000, reason: '' }),
    });
    assert.strictEqual(adjFail.status, 400, 'Fee adjustment without reason must be rejected');

    const adjOk = await req('/school/fee-adjustments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        studentId: techStudentId,
        invoiceId: etienneInv.id,
        adjustmentType: 'DISCOUNT',
        amountDelta: 5000,
        reason: 'Sibling Tuition Waiver Approved',
      }),
    });
    assert.strictEqual(adjOk.status, 201);
    assert.strictEqual(Number(adjOk.json.newTotal), etienneInv.total_amount - 5000);

    // Publish Fee Schedule & verify PDF + CSV exports
    const pubSched = await req('/school/fee-schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ academicYearId: yearId, title: '2026-2027 Fee Schedule', publishNow: true }),
    });
    assert.strictEqual(pubSched.status, 201);

    const csvExport = await req('/school/fee-schedules/export?format=csv', { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.strictEqual(csvExport.status, 200);
    assert(csvExport.text.includes('Technical Workshop Levy'), 'CSV export must contain school fee rows');

    const pdfExport = await req('/school/fee-schedules/export?format=pdf', { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.strictEqual(pdfExport.status, 200);
    assert.strictEqual(pdfExport.headers.get('content-type'), 'application/pdf');

    // 12. Section 19: Branding Upload (PNG + Sanitized SVG) & Expanded Profile
    const logoForm = new FormData();
    logoForm.append('assetType', 'MAIN_LOGO');
    logoForm.append('asset', new Blob([validPng], { type: 'image/png' }), 'school-logo.png');
    const logoUp = await fetch(`${base}/school/branding-assets`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: logoForm,
    });
    assert.strictEqual(logoUp.status, 201);

    const maliciousSvg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="10" height="10" onclick="evil()"/></svg>';
    const svgForm = new FormData();
    svgForm.append('assetType', 'BANNER');
    svgForm.append('asset', new Blob([maliciousSvg], { type: 'image/svg+xml' }), 'banner.svg');
    const svgUp = await fetch(`${base}/school/branding-assets`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: svgForm,
    });
    assert.strictEqual(svgUp.status, 201);
    const svgJson = (await svgUp.json()) as { id: number };
    const fetchedSvg = await req(`/public/branding-assets/${svgJson.id}`);
    assert.strictEqual(fetchedSvg.status, 200);
    assert(!fetchedSvg.text.includes('<script'), 'SVG sanitizer must strip script tags');
    assert(!fetchedSvg.text.includes('onclick='), 'SVG sanitizer must strip event handler attributes');

    // 13. Section 20: Official Versioned Digital Signatures & Signed Receipt Verification
    const drawnPngBytes = Buffer.concat([validPng, Buffer.alloc(32, 0)]);
    const drawnPngBase64 = `data:image/png;base64,${drawnPngBytes.toString('base64')}`;
    const sig1 = await req('/school/signatures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        adminFullName: 'Principal Alice',
        officialDesignation: 'Principal',
        signatureMode: 'DRAWN',
        signatureDataUrl: drawnPngBase64,
      }),
    });
    assert.strictEqual(sig1.status, 201);
    assert.strictEqual(sig1.json.version, 1);

    const sig2 = await req('/school/signatures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        adminFullName: 'Principal Alice M.',
        officialDesignation: 'Executive Principal',
        signatureMode: 'DRAWN',
        signatureDataUrl: drawnPngBase64,
      }),
    });
    assert.strictEqual(sig2.status, 201);
    assert.strictEqual(sig2.json.version, 2);

    // Submit & confirm a payment on Etienne's invoice to verify v2 signature linkage
    const etPayForm = new FormData();
    etPayForm.append('studentId', String(techStudentId));
    etPayForm.append('invoiceId', String(etienneInv.id));
    etPayForm.append('paymentMethod', 'MTN_MOMO');
    etPayForm.append('amountSubmitted', '10000');
    etPayForm.append('senderNumber', '+237677554433');
    etPayForm.append('transactionRef', 'MP261209.SIG.V2');
    etPayForm.append('transactionDate', '2026-12-09');
    etPayForm.append('proof', new Blob([validPng], { type: 'image/png' }), 'sig_proof.png');
    const etSubRes = await fetch(`${base}/payments/submissions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: etPayForm,
    });
    assert.strictEqual(etSubRes.status, 201);
    const etSubJson = (await etSubRes.json()) as { id: number };
    const etConfirm = await req(`/payments/submissions/${etSubJson.id}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ action: 'CONFIRM' }),
    });
    assert.strictEqual(etConfirm.status, 200);
    const signedVerify = await req(`/public/verify-receipt/${String(etConfirm.json.verificationCode)}`);
    assert.strictEqual(signedVerify.status, 200);
    const vReceipt = signedVerify.json.receipt as Record<string, unknown>;
    assert.strictEqual(vReceipt.approving_admin_name, 'Principal Alice');
    assert.strictEqual(vReceipt.signature_config_version, 2);
    assert.strictEqual(vReceipt.signature_verification_status, 'VALID');
    assert(String(vReceipt.document_sha256).length === 64, 'Signed receipt must have SHA-256 digest');

    // 14. Section 21 & RBAC: Public Pages, AdSense Validation, Readiness Checklist & RBAC Blocks
    const teacherPageBlock = await req('/school/public-pages/home', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({ titleEn: 'Unauthorized Edit' }),
    });
    assert.strictEqual(teacherPageBlock.status, 403, 'Teachers must be blocked from editing public website pages');

    const badAdsense = await req('/school/website-ads', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ adsensePublisherId: 'invalid-id', adsEnabled: true }),
    });
    assert.strictEqual(badAdsense.status, 400, 'Invalid AdSense publisher ID format must be rejected');

    const goodAdsense = await req('/school/website-ads', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        adsensePublisherId: 'ca-pub-1234567890123456',
        adsEnabled: true,
        cookieConsentEnabled: true,
        placements: { header: false, sidebar: true, in_content: false, footer: false },
      }),
    });
    assert.strictEqual(goodAdsense.status, 200);

    const pubSchool = await req(`/public/schools/${(sA.json.school as { slug: string }).slug}`);
    assert.strictEqual(pubSchool.status, 200);
    assert((pubSchool.json.pages as unknown[]).length >= 10, 'Public school microsite must expose core & legal pages');
    assert(pubSchool.json.publishedFeeSchedule, 'Public school microsite must expose published fee schedule');

    const readiness = await req('/school/website-readiness', { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.strictEqual(readiness.status, 200);
    assert.strictEqual(typeof readiness.json.readinessScore, 'number');

    // 15. Sections 25–31: Technical Trades, General Streams/Series, Curriculum & Weights, Student Enrolment, Report Cards, Trade Fees & Ad Isolation
    // Seed Anglophone starter trades (BC, MM, EPS, BT) + create custom Francophone trade & level without forced 1:1 equivalence
    const seedTrades = await req('/school/trades/seed-presets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ systemCode: 'ANGLOPHONE', codes: ['BC', 'MM', 'EPS', 'BT'] }),
    });
    assert.strictEqual(seedTrades.status, 201);
    assert.strictEqual(Number(seedTrades.json.added), 4);

    const frTradeRes = await req('/school/trades', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        systemCode: 'FRANCOPHONE',
        code: 'MECA_AUTO',
        nameEn: 'Automotive Mechanics (FR)',
        nameFr: 'Mécanique Automobile',
        practicalFocus: 'Atelier diagnostic moteur',
      }),
    });
    assert.strictEqual(frTradeRes.status, 201);

    // Seed General Streams & Francophone Series
    const seedStreams = await req('/school/streams/seed-presets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({}),
    });
    assert.strictEqual(seedStreams.status, 201);
    assert(Number(seedStreams.json.added) >= 4);

    // Create subjects for Building Construction (BC), Bespoke Tailoring (BT), and Science Stream (SCI)
    const createSubj = async (code: string, nameEn: string, nameFr: string, subjectType: string, defaultHasPractical: boolean, coefficient = 3) => {
      const r = await req('/school/subjects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ code, nameEn, nameFr, subjectType, defaultHasPractical, coefficient }),
      });
      assert.strictEqual(r.status, 201, `Failed to create subject ${code}`);
      return Number(r.json.id);
    };

    const masonryId = await createSubj('BC_MAS', 'Masonry & Concrete Work', 'Maçonnerie', 'PRACTICAL', true, 4);
    const techDrawId = await createSubj('BC_DRA', 'Architectural Drawing', 'Dessin Technique', 'TECHNICAL_THEORY', true, 3);
    const tailoringId = await createSubj('BT_PAT', 'Pattern Drafting & Garment Lab', 'Patronage et Couture', 'PRACTICAL', true, 4);
    const physicsId = await createSubj('PHY_ADV', 'Advanced Physics', 'Physique Avancée', 'CORE', true, 4);
    const chemId = await createSubj('CHE_ADV', 'Chemistry', 'Chimie', 'CORE', true, 3);
    const ictElecId = await createSubj('ICT_OPT', 'Applied Computing Elective', 'Informatique Optionnelle', 'ELECTIVE', false, 2);
    const litElecId = await createSubj('LIT_OPT', 'World Literature Elective', 'Littérature Optionnelle', 'ELECTIVE', false, 2);

    const currOverview = await req('/school/curriculum/overview', { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.strictEqual(currOverview.status, 200);
    const tradesList = currOverview.json.trades as Array<{ id: number; code: string; system_code: string }>;
    const streamsList = currOverview.json.streams as Array<{ id: number; code: string; system_code: string }>;

    const bcTrade = tradesList.find((t) => t.code === 'BC' && t.system_code === 'ANGLOPHONE')!;
    const btTrade = tradesList.find((t) => t.code === 'BT' && t.system_code === 'ANGLOPHONE')!;
    const sciStream = streamsList.find((s) => s.code === 'SCI' && s.system_code === 'ANGLOPHONE')!;
    const serieC = streamsList.find((s) => s.code === 'SERIE_C' && s.system_code === 'FRANCOPHONE')!;
    assert(bcTrade && btTrade && sciStream && serieC);

    // Restrict Science stream maxElectives to 1 to test stream elective cap enforcement
    await req(`/school/streams/${sciStream.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ minElectives: 0, maxElectives: 1 }),
    });

    // Validation tests: weights != 100 -> 400; self-prerequisite -> 400
    const badWeights = await req('/school/curriculum/assignments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        academicYearId: yearId,
        educationSystem: 'ANGLOPHONE',
        pathwayType: 'TECHNICAL',
        tradeId: bcTrade.id,
        subjectId: masonryId,
        caWeightPct: 30,
        practicalWeightPct: 30,
        examWeightPct: 30,
      }),
    });
    assert.strictEqual(badWeights.status, 400, 'Curriculum weights not summing to 100 must be rejected');

    const selfPrereq = await req('/school/curriculum/assignments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        academicYearId: yearId,
        educationSystem: 'ANGLOPHONE',
        pathwayType: 'TECHNICAL',
        tradeId: bcTrade.id,
        subjectId: masonryId,
        prerequisiteSubjectId: masonryId,
        caWeightPct: 20,
        practicalWeightPct: 40,
        examWeightPct: 40,
      }),
    });
    assert.strictEqual(selfPrereq.status, 400, 'Self-prerequisite must be rejected');

    // Create published curriculum version & assign distinct subjects to BC vs BT vs SCI
    const curVer1 = await req('/school/curriculum/versions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ academicYearId: yearId, title: '2026-2027 Master Curriculum', publishNow: true }),
    });
    assert.strictEqual(curVer1.status, 201);
    const curVer1Id = Number(curVer1.json.id);

    const assignSubj = async (payload: Record<string, unknown>) => {
      const r = await req('/school/curriculum/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ academicYearId: yearId, curriculumVersionId: curVer1Id, ...payload }),
      });
      assert.strictEqual(r.status, 201);
      return Number(r.json.id);
    };

    const bcMasonryAssignId = await assignSubj({
      educationSystem: 'ANGLOPHONE',
      pathwayType: 'TECHNICAL',
      tradeId: bcTrade.id,
      subjectId: masonryId,
      isCompulsory: true,
      coefficient: 4,
      caWeightPct: 20,
      practicalWeightPct: 40,
      examWeightPct: 40,
      hasPractical: true,
    });
    await assignSubj({
      educationSystem: 'ANGLOPHONE',
      pathwayType: 'TECHNICAL',
      tradeId: bcTrade.id,
      subjectId: techDrawId,
      isCompulsory: true,
      coefficient: 3,
      caWeightPct: 30,
      practicalWeightPct: 20,
      examWeightPct: 50,
      hasPractical: true,
    });
    await assignSubj({
      educationSystem: 'ANGLOPHONE',
      pathwayType: 'TECHNICAL',
      tradeId: btTrade.id,
      subjectId: tailoringId,
      isCompulsory: true,
      coefficient: 4,
      caWeightPct: 20,
      practicalWeightPct: 50,
      examWeightPct: 30,
      hasPractical: true,
    });
    await assignSubj({
      educationSystem: 'ANGLOPHONE',
      pathwayType: 'GENERAL',
      streamId: sciStream.id,
      subjectId: physicsId,
      isCompulsory: true,
      coefficient: 4,
      caWeightPct: 25,
      practicalWeightPct: 25,
      examWeightPct: 50,
      hasPractical: true,
    });
    await assignSubj({
      educationSystem: 'ANGLOPHONE',
      pathwayType: 'GENERAL',
      streamId: sciStream.id,
      subjectId: ictElecId,
      isCompulsory: false,
      coefficient: 2,
      caWeightPct: 40,
      practicalWeightPct: 0,
      examWeightPct: 60,
      hasPractical: false,
    });
    await assignSubj({
      educationSystem: 'ANGLOPHONE',
      pathwayType: 'GENERAL',
      streamId: sciStream.id,
      subjectId: litElecId,
      isCompulsory: false,
      coefficient: 2,
      caWeightPct: 40,
      practicalWeightPct: 0,
      examWeightPct: 60,
      hasPractical: false,
    });

    // Duplicate assignment conflict check -> 409
    const dupAssign = await req('/school/curriculum/assignments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        academicYearId: yearId,
        educationSystem: 'ANGLOPHONE',
        pathwayType: 'TECHNICAL',
        tradeId: bcTrade.id,
        subjectId: masonryId,
        caWeightPct: 30,
        practicalWeightPct: 30,
        examWeightPct: 40,
      }),
    });
    assert.strictEqual(dupAssign.status, 409, 'Duplicate subject in same trade scope must be blocked');

    // Trade-specific fee rule scoped exclusively to BC vs BT
    const bcFeeRes = await req('/school/fee-structures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        academicYearId: yearId,
        classId: year1Tech.id,
        tradeId: bcTrade.id,
        category: 'PRACTICAL_WORKSHOP',
        title: 'BC Masonry Cement & Tools Levy',
        amount: 18000,
        dueDate: '2026-12-31',
        isMandatory: true,
      }),
    });
    assert.strictEqual(bcFeeRes.status, 201);

    // Parent registers child into Building Construction (BC) via admission -> Admin approves -> verify trade fee & BC subjects only
    const bcAdm = await req('/admissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${parentToken}` },
      body: JSON.stringify({
        studentFullName: 'Benoit Mason',
        requestedClassId: year1Tech.id,
        educationSystem: 'ANGLOPHONE',
        pathwayType: 'TECHNICAL',
        tradeId: bcTrade.id,
        submitNow: true,
      }),
    });
    assert.strictEqual(bcAdm.status, 201);
    const bcApprove = await req(`/admissions/${Number(bcAdm.json.id)}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ action: 'APPROVE', assignedClassId: year1Tech.id, tradeId: bcTrade.id }),
    });
    assert.strictEqual(bcApprove.status, 200);
    const bcStudentId = Number(bcApprove.json.studentId);

    // Enroll BT student -> must NOT receive BC Masonry Cement & Tools Levy or BC Masonry subject
    const btEnroll = await req('/students/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        studentFullName: 'Sylvie Tailor',
        classId: year1Tech.id,
        educationSystem: 'ANGLOPHONE',
        pathwayType: 'TECHNICAL',
        tradeId: btTrade.id,
        existingParentId: parentJeanId,
      }),
    });
    assert.strictEqual(btEnroll.status, 201);
    const btStudentId = Number(btEnroll.json.studentId);

    const bcSnap = await req(`/students/${bcStudentId}/fee-snapshot`, { headers: { Authorization: `Bearer ${tokenA}` } });
    const btSnap = await req(`/students/${btStudentId}/fee-snapshot`, { headers: { Authorization: `Bearer ${tokenA}` } });
    const bcSnapItems = (bcSnap.json.snapshots as Array<{ fee_items_json: string }>)[0].fee_items_json;
    const btSnapItems = (btSnap.json.snapshots as Array<{ fee_items_json: string }>)[0].fee_items_json;
    assert(bcSnapItems.includes('BC Masonry Cement & Tools Levy'), 'BC student must receive BC-scoped workshop fee');
    assert(!btSnapItems.includes('BC Masonry Cement & Tools Levy'), 'BT student must NOT be billed BC-scoped workshop fee');

    // Trade deletion protection when student enrolled -> 409
    const delTradeBlocked = await req(`/school/trades/${bcTrade.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(delTradeBlocked.status, 409, 'Deleting a trade with enrolled students must be blocked');

    // Verify BC student's registered subjects contain BC_MAS + BC_DRA and NOT BT_PAT
    const bcSubjects = await req(`/students/${bcStudentId}/subjects`, { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.strictEqual(bcSubjects.status, 200);
    const bcEnrolled = bcSubjects.json.enrolled as Array<{ subject_id: number; subject_code_snapshot: string }>;
    assert(bcEnrolled.some((e) => e.subject_id === masonryId), 'BC student must be auto-enrolled in BC Masonry');
    assert(!bcEnrolled.some((e) => e.subject_id === tailoringId), 'BC student must NOT be enrolled in BT Tailoring');

    // General Science stream student with elective selection & cap enforcement
    const form4Class = allClasses.find((c) => c.name === 'Form 4' && c.education_system === 'ANGLOPHONE' && c.pathway_type === 'GENERAL')!;
    const sciEnrollTooMany = await req('/students/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        studentFullName: 'Too Many Electives',
        classId: form4Class.id,
        educationSystem: 'ANGLOPHONE',
        pathwayType: 'GENERAL',
        streamId: sciStream.id,
        selectedElectiveIds: [ictElecId, litElecId],
        existingParentId: parentJeanId,
      }),
    });
    assert.strictEqual(sciEnrollTooMany.status, 400, 'Exceeding stream max_electives must be rejected');

    const sciEnrollOk = await req('/students/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        studentFullName: 'Nadia Science',
        classId: form4Class.id,
        educationSystem: 'ANGLOPHONE',
        pathwayType: 'GENERAL',
        streamId: sciStream.id,
        selectedElectiveIds: [ictElecId],
        existingParentId: parentJeanId,
      }),
    });
    assert.strictEqual(sciEnrollOk.status, 201);
    const sciStudentId = Number(sciEnrollOk.json.studentId);

    // Teacher RBAC: assign Teacher Marc ONLY to Year 1 Technical BC Masonry; verify block on unassigned subject & curriculum edits
    const teacherCurrEditBlock = await req('/school/trades', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({ systemCode: 'ANGLOPHONE', code: 'HACK', nameEn: 'Hack Trade' }),
    });
    assert.strictEqual(teacherCurrEditBlock.status, 403, 'Teachers must be blocked from creating trades/curriculum');

    const usersRes = await req('/school/staff', { headers: { Authorization: `Bearer ${tokenA}` } });
    const marcStaff = (usersRes.json.staff as Array<{ id: number; email: string }>).find((u) => u.email === 'marc@horizon.test')!;
    const assignTeacherRes = await req('/school/teacher-assignments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        teacherUserId: marcStaff.id,
        classId: year1Tech.id,
        subjectId: masonryId,
        academicYearId: yearId,
        tradeId: bcTrade.id,
      }),
    });
    assert.strictEqual(assignTeacherRes.status, 201);

    // Teacher blocked from grading unassigned subject (techDrawId)
    const teacherUnassignedGrade = await req('/academic-results', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({
        studentId: bcStudentId,
        subjectId: techDrawId,
        term: 'Term 1',
        caScore: 15,
        practicalScore: 16,
        examScore: 14,
      }),
    });
    assert.strictEqual(teacherUnassignedGrade.status, 403, 'Teacher cannot grade unassigned subject');

    // Cannot grade unregistered subject (tailoringId) for BC student even as Principal -> 400
    const unregGrade = await req('/academic-results', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        studentId: bcStudentId,
        subjectId: tailoringId,
        term: 'Term 1',
        caScore: 15,
        practicalScore: 16,
        examScore: 14,
      }),
    });
    assert.strictEqual(unregGrade.status, 400, 'Cannot record grade for subject student is not registered in');

    // Teacher records CA + Practical + Written Exam for BC Masonry (20% CA + 40% Prac + 40% Exam):
    // 15*0.2 + 18*0.4 + 14*0.4 = 3 + 7.2 + 5.6 = 15.8; weighted = 15.8 * 4 = 63.2
    const teacherGradeOk = await req('/academic-results', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({
        studentId: bcStudentId,
        subjectId: masonryId,
        term: 'Term 1',
        caScore: 15,
        practicalScore: 18,
        examScore: 14,
        isPublished: true,
      }),
    });
    assert.strictEqual(teacherGradeOk.status, 201);
    assert.strictEqual(Number(teacherGradeOk.json.totalScore), 15.8);
    assert.strictEqual(Number(teacherGradeOk.json.weightedScore), 63.2);

    // Modify future curriculum weight/coef -> historical report card keeps snapshot coefficient 4 and total 15.8!
    await req(`/school/curriculum/assignments/${bcMasonryAssignId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ coefficient: 7, caWeightPct: 10, practicalWeightPct: 50, examWeightPct: 40 }),
    });

    const bcReportJson = await req(`/students/${bcStudentId}/report-card?term=Term%201&format=json`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.strictEqual(bcReportJson.status, 200);
    const rcSubjects = bcReportJson.json.subjects as Array<{ subjectId: number; coefficient: number; totalScore: number }>;
    assert(!rcSubjects.some((s) => s.subjectId === tailoringId), 'Report card must not include subjects from other trades');
    const rcMasonry = rcSubjects.find((s) => s.subjectId === masonryId)!;
    assert.strictEqual(rcMasonry.coefficient, 4, 'Historical report card must retain snapshot coefficient');
    assert.strictEqual(rcMasonry.totalScore, 15.8, 'Historical report card must retain computed score');

    const bcReportPdf = await fetch(`${base}/students/${bcStudentId}/report-card?term=Term%201&format=pdf`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.strictEqual(bcReportPdf.status, 200);
    assert.strictEqual(bcReportPdf.headers.get('content-type'), 'application/pdf');
    const rcPdfText = Buffer.from(await bcReportPdf.arrayBuffer()).toString('latin1');
    assert(rcPdfText.startsWith('%PDF-'), 'Report card PDF must be valid PDF bytes');

    const rcVerCode = String(bcReportJson.json.verificationCode || '');
    assert(rcVerCode.startsWith('KRR-RC-'), 'Generated report card must carry a KRR-RC verification code');

    // 16. Report Card Scanner & Anti-Fraud Verification System (Configurable Rules + Public QR Verify + Revocation)
    const pubVerifyRc = await req(`/public/verify-report-card/${encodeURIComponent(rcVerCode)}`);
    assert.strictEqual(pubVerifyRc.status, 200);
    assert.strictEqual(pubVerifyRc.json.verified, true);
    assert.strictEqual((pubVerifyRc.json.reportCard as { weighted_average: number }).weighted_average, 15.8);

    // Teacher blocked from editing anti-fraud scanner config (403); Admin allowed (200)
    const teacherScannerCfg = await req('/school/report-card-scanner/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({ average_tolerance: 0.2 }),
    });
    assert.strictEqual(teacherScannerCfg.status, 403, 'Teacher must not modify anti-fraud scanner rules');

    const adminScannerCfg = await req('/school/report-card-scanner/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        average_tolerance: 0.2,
        check_arithmetic_consistency: true,
        detect_visual_tampering: true,
        allow_public_qr_verification: true,
      }),
    });
    assert.strictEqual(adminScannerCfg.status, 200);
    assert.strictEqual((adminScannerCfg.json.config as { average_tolerance: number }).average_tolerance, 0.2);

    // Scan valid report card verification code -> AUTHENTIC
    const scanValid = await req('/school/report-card-scanner/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        verificationCode: rcVerCode,
        claimedStudentName: 'Benoit Mason',
        claimedAverage: 15.8,
        scanSource: 'QR_CODE',
      }),
    });
    assert.strictEqual(scanValid.status, 201);
    assert.strictEqual(scanValid.json.verdict, 'AUTHENTIC');

    // Scan with tampered average -> FRAUD_DETECTED
    const scanTampered = await req('/school/report-card-scanner/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        verificationCode: rcVerCode,
        claimedStudentName: 'Benoit Mason',
        claimedAverage: 19.5,
        scanSource: 'UPLOAD',
      }),
    });
    assert.strictEqual(scanTampered.status, 201);
    assert.strictEqual(scanTampered.json.verdict, 'FRAUD_DETECTED', 'Tampered average vs registry must trigger FRAUD_DETECTED');
    assert((scanTampered.json.fraudFlags as string[]).includes('OFFICIAL_RECORD_AVERAGE_MISMATCH'));

    // Overview lists issued records & scans; revoking record invalidates public verify and future scans
    const scannerOverview = await req('/school/report-card-scanner/overview', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(scannerOverview.status, 200);
    const issuedRec = (scannerOverview.json.issuedRecords as Array<{ id: number; verification_code: string }>).find(
      (r) => r.verification_code === rcVerCode
    )!;
    assert(issuedRec);

    const revokeRec = await req(`/school/report-card-scanner/records/${issuedRec.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ status: 'REVOKED', reason: 'Superseded by corrected transcript' }),
    });
    assert.strictEqual(revokeRec.status, 200);

    const pubVerifyRevoked = await req(`/public/verify-report-card/${encodeURIComponent(rcVerCode)}`);
    assert.strictEqual(pubVerifyRevoked.status, 200);
    assert.strictEqual(pubVerifyRevoked.json.verified, false);

    const scanRevoked = await req('/school/report-card-scanner/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ verificationCode: rcVerCode, scanSource: 'QR_CODE' }),
    });
    assert.strictEqual(scanRevoked.status, 201);
    assert.strictEqual(scanRevoked.json.verdict, 'FRAUD_DETECTED');

    // Reinstate record and confirm review workflow on tampered scan
    await req(`/school/report-card-scanner/records/${issuedRec.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ status: 'VALID' }),
    });
    const reviewScan = await req(`/school/report-card-scanner/scans/${Number(scanTampered.json.scanId)}/review`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ reviewStatus: 'CONFIRMED_FRAUD', reviewNotes: 'Verified manipulated PDF average' }),
    });
    assert.strictEqual(reviewScan.status, 200);

    // Copy curriculum to a new Academic Year & verify Curriculum CSV (UTF-8 BOM) + PDF exports
    const nextYearRes = await req('/school/academic-years', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ name: '2027-2028', startDate: '2027-09-01', endDate: '2028-06-30', isCurrent: false }),
    });
    assert.strictEqual(nextYearRes.status, 201);
    const copyCurriculum = await req('/school/curriculum/versions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        academicYearId: Number(nextYearRes.json.id),
        title: '2027-2028 Rolled Over Curriculum',
        copyFromYearId: yearId,
        publishNow: false,
      }),
    });
    assert.strictEqual(copyCurriculum.status, 201);
    assert((copyCurriculum.json.copiedAssignments as number) >= 6, 'Copy-from-prior-year must duplicate curriculum rows');

    const curCsvResp = await fetch(`${base}/school/curriculum/export?format=csv`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(curCsvResp.status, 200);
    const curCsvBuf = Buffer.from(await curCsvResp.arrayBuffer());
    assert.strictEqual(curCsvBuf.subarray(0, 3).toString('hex'), 'efbbbf', 'Curriculum CSV export must include UTF-8 BOM for Excel');
    assert(curCsvBuf.toString('utf8').includes('BC_MAS'));

    const curPdf = await fetch(`${base}/school/curriculum/export?format=pdf`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(curPdf.status, 200);
    assert.strictEqual(curPdf.headers.get('content-type'), 'application/pdf');

    // Verify Nadia Science student has physics + ICT elective and NOT literature elective
    const sciSubjs = await req(`/students/${sciStudentId}/subjects`, { headers: { Authorization: `Bearer ${tokenA}` } });
    const sciEnrolled = sciSubjs.json.enrolled as Array<{ subject_id: number }>;
    assert(sciEnrolled.some((e) => e.subject_id === physicsId));
    assert(sciEnrolled.some((e) => e.subject_id === ictElecId));
    assert(!sciEnrolled.some((e) => e.subject_id === litElecId));

    // Section 31 Static Code & Layout Check: Verify ZERO advertising/AdSense markers exist inside Admin, Parent, Student, Auth, Payment, or Receipt code
    const adminSrc = fs.readFileSync(path.join(origCwd, 'src/components/AdminDashboard.tsx'), 'utf8');
    const parentSrc = fs.readFileSync(path.join(origCwd, 'src/components/ParentPortal.tsx'), 'utf8');
    const studentSrc = fs.readFileSync(path.join(origCwd, 'src/components/StudentPortal.tsx'), 'utf8');
    const opsSrc = fs.readFileSync(path.join(origCwd, 'src/components/admin/SchoolOperationsPanel.tsx'), 'utf8');
    const publicSrc = fs.readFileSync(path.join(origCwd, 'src/components/PublicPortal.tsx'), 'utf8');
    assert(!adminSrc.includes('data-adsense-slot') && !adminSrc.includes('adsbygoogle'), 'AdminDashboard must never render ad slots');
    assert(!parentSrc.includes('data-adsense-slot') && !parentSrc.includes('adsbygoogle'), 'ParentPortal must never render ad slots');
    assert(!studentSrc.includes('data-adsense-slot') && !studentSrc.includes('adsbygoogle'), 'StudentPortal must never render ad slots');
    assert(!opsSrc.includes('data-adsense-slot') && !opsSrc.includes('adsbygoogle'), 'SchoolOperationsPanel must never render ad slots');
    assert(
      publicSrc.includes('!authModalOpen &&') && publicSrc.includes('!verifyResult &&') && publicSrc.includes('!initialVerifyCode'),
      'PublicPortal ads must strictly exclude auth modals and receipt verification views'
    );

    // 32. Password Change, Forgot Password (no raw token leak) & Reset Password (invalidates sessions)
    const forgotRes = await req('/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'jean@parent.test' }),
    });
    assert.strictEqual(forgotRes.status, 200);
    assert(!('token' in forgotRes.json) && !('resetToken' in forgotRes.json), 'Forgot-password must never leak raw tokens');
    const parentUserRow = db.prepare(`SELECT id FROM users WHERE email = ?`).get('jean@parent.test') as { id: number };
    const storedResetCnt = (db.prepare(`SELECT COUNT(*) AS cnt FROM password_reset_tokens WHERE user_id = ?`).get(parentUserRow.id) as { cnt: number }).cnt;
    assert(storedResetCnt >= 1, 'Hashed reset token must be persisted');

    const rawResetSecret = 'reset_test_secret_123456';
    db.prepare(`INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, datetime('now', '+1 hour'))`)
      .run(parentUserRow.id, hashToken(rawResetSecret));
    const resetRes = await req('/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: rawResetSecret, newPassword: 'ParentReset2026!' }),
    });
    assert.strictEqual(resetRes.status, 200);
    const oldParentSessAfterReset = await req('/students', { headers: { Authorization: `Bearer ${parentToken}` } });
    assert.strictEqual(oldParentSessAfterReset.status, 401, 'Old sessions must be revoked upon password reset');

    const newParentLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'jean@parent.test', password: 'ParentReset2026!' }),
    });
    assert.strictEqual(newParentLogin.status, 200);
    const parentToken2 = String(newParentLogin.json.token);

    const changePwRes = await req('/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${parentToken2}` },
      body: JSON.stringify({ currentPassword: 'ParentReset2026!', newPassword: 'ParentChanged2026!' }),
    });
    assert.strictEqual(changePwRes.status, 200);

    // 33. Student Portal Provisioning + Strict IDOR & RBAC Isolation
    const stuAcctRes = await req(`/school/students/${bcStudentId}/account`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ email: 'bc.student@horizon.test', password: 'StudentPass123!' }),
    });
    assert.strictEqual(stuAcctRes.status, 201);

    const stuLoginRes = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bc.student@horizon.test', password: 'StudentPass123!' }),
    });
    assert.strictEqual(stuLoginRes.status, 200);
    const stuToken = String(stuLoginRes.json.token);

    const stuPortalRes = await req('/student/portal', { headers: { Authorization: `Bearer ${stuToken}` } });
    assert.strictEqual(stuPortalRes.status, 200);
    assert.strictEqual((stuPortalRes.json.student as { id: number }).id, bcStudentId);

    // Student IDOR/RBAC verification: cannot read sibling/other student directory, subjects, report card, or submit payments
    const stuDirRes = await req('/students', { headers: { Authorization: `Bearer ${stuToken}` } });
    assert.strictEqual(stuDirRes.status, 200);
    assert.strictEqual((stuDirRes.json.students as Array<{ id: number }>).length, 1, 'Student /students directory must return ONLY self');
    assert.strictEqual((stuDirRes.json.students as Array<{ id: number }>)[0].id, bcStudentId);

    const stuOtherAcad = await req(`/students/${sciStudentId}/academics`, { headers: { Authorization: `Bearer ${stuToken}` } });
    assert.strictEqual(stuOtherAcad.status, 403, 'Student must be blocked from another student academics');
    const stuOtherSubjs = await req(`/students/${sciStudentId}/subjects`, { headers: { Authorization: `Bearer ${stuToken}` } });
    assert.strictEqual(stuOtherSubjs.status, 403, 'Student must be blocked from another student subjects');
    const stuOtherRc = await req(`/students/${sciStudentId}/report-card`, { headers: { Authorization: `Bearer ${stuToken}` } });
    assert.strictEqual(stuOtherRc.status, 403, 'Student must be blocked from another student report card');
    const stuOtherTranscript = await req(`/students/${sciStudentId}/transcript`, { headers: { Authorization: `Bearer ${stuToken}` } });
    assert.strictEqual(stuOtherTranscript.status, 403, 'Student must be blocked from another student transcript');

    const stuPlanBlock = await req('/installments/plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stuToken}` },
      body: JSON.stringify({ invoiceId: 1 }),
    });
    assert.strictEqual(stuPlanBlock.status, 403, 'Students cannot create payment plans');

    // Teacher RBAC: blocked from unassigned class attendance, rankings, and unassigned student academics
    const teacherUnassignedStu = await req(`/students/${sciStudentId}/academics`, { headers: { Authorization: `Bearer ${teacherToken}` } });
    assert.strictEqual(teacherUnassignedStu.status, 403, 'Teacher cannot view unassigned class student academics');
    const teacherUnassignedAtt = await req('/school/attendance/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({
        classId: form4Class.id,
        attendanceDate: '2026-10-12',
        records: [{ studentId: sciStudentId, status: 'PRESENT' }],
      }),
    });
    assert.strictEqual(teacherUnassignedAtt.status, 403, 'Teacher cannot mark attendance for unassigned class');

    // 34. Attendance, HR/Departments, Timetable, Events, Leave Approval, Discipline, Rankings, Transcript, Messaging & Modules
    const teacherAttOk = await req('/school/attendance/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({
        classId: year1Tech.id,
        attendanceDate: '2026-10-12',
        records: [{ studentId: bcStudentId, status: 'PRESENT', note: 'On time' }],
      }),
    });
    assert.strictEqual(teacherAttOk.status, 201);
    assert.strictEqual(teacherAttOk.json.saved, 1);

    const deptRes = await req('/school/departments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ code: 'CIVIL', nameEn: 'Civil & Building Trades', nameFr: 'Génie Civil' }),
    });
    assert.strictEqual(deptRes.status, 201);

    const hrProfileRes = await req(`/school/staff/${marcStaff.id}/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ departmentId: deptRes.json.id, staffCode: 'STF-001', jobTitle: 'Workshop Instructor' }),
    });
    assert.strictEqual(hrProfileRes.status, 200);

    const staffAttRes = await req('/school/staff-attendance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ userId: marcStaff.id, attendanceDate: '2026-10-12', status: 'PRESENT' }),
    });
    assert.strictEqual(staffAttRes.status, 201);

    const ttRes = await req('/school/timetable', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        academicYearId: yearId,
        classId: year1Tech.id,
        subjectId: masonryId,
        teacherUserId: marcStaff.id,
        dayOfWeek: 1,
        startTime: '08:00',
        endTime: '10:00',
        roomLabel: 'Workshop A',
      }),
    });
    assert.strictEqual(ttRes.status, 201);

    const evRes = await req('/school/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ titleEn: 'Technical Open Day', titleFr: 'Journée Portes Ouvertes', startDate: '2026-11-15', location: 'Main Campus' }),
    });
    assert.strictEqual(evRes.status, 201);

    const leaveCreate = await req('/school/leave-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${parentToken2}` },
      body: JSON.stringify({ studentId, leaveType: 'MEDICAL', startDate: '2026-10-15', endDate: '2026-10-16', reason: 'Clinic appointment' }),
    });
    assert.strictEqual(leaveCreate.status, 201);
    const leaveApprove = await req(`/school/leave-requests/${leaveCreate.json.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ status: 'APPROVED', reviewNote: 'Excused absence noted' }),
    });
    assert.strictEqual(leaveApprove.status, 200);

    const discCreate = await req('/school/disciplinary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({ studentId: bcStudentId, incidentDate: '2026-10-12', category: 'SAFETY', severity: 'LOW', description: 'Forgot safety boots in lab' }),
    });
    assert.strictEqual(discCreate.status, 201);

    const rankRes = await req(`/school/classes/${year1Tech.id}/rankings?term=Term%201`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    assert.strictEqual(rankRes.status, 200);
    assert((rankRes.json.rankings as Array<{ studentId: number; rank: number }>).some((r) => r.studentId === bcStudentId && r.rank === 1));

    const transcriptRes = await req(`/students/${bcStudentId}/transcript`, { headers: { Authorization: `Bearer ${stuToken}` } });
    assert.strictEqual(transcriptRes.status, 200);
    assert.strictEqual(Number(transcriptRes.json.cumulativeAverage), 15.8);

    // Direct messaging + strict block on student->parent messaging
    const msgBlock = await req('/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stuToken}` },
      body: JSON.stringify({ recipientUserId: parentUserRow.id, subject: 'Hi', body: 'Direct' }),
    });
    assert.strictEqual(msgBlock.status, 403, 'Students cannot directly message parents/other students');

    const msgOk = await req('/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stuToken}` },
      body: JSON.stringify({ recipientUserId: marcStaff.id, subject: 'Practical Question', body: 'Do we bring PPE tomorrow?' }),
    });
    assert.strictEqual(msgOk.status, 201);

    // 35. Optional Module Toggles + Library/Resources/Transport/Boarding
    const bkRes = await req('/school/library/books', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ title: 'Masonry Craft Handbook', author: 'J. Doe', copiesTotal: 2 }),
    });
    assert.strictEqual(bkRes.status, 201);
    const lnRes = await req('/school/library/loans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ bookId: bkRes.json.id, studentId: bcStudentId, dueDate: '2026-11-01' }),
    });
    assert.strictEqual(lnRes.status, 201);
    const retRes = await req(`/school/library/loans/${lnRes.json.id}/return`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(retRes.status, 200);

    const trRoute = await req('/school/transport/routes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ routeName: 'Bonaberi Express', annualFee: 50000 }),
    });
    assert.strictEqual(trRoute.status, 201);
    const trAlloc = await req('/school/transport/allocations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ routeId: trRoute.json.id, studentId: bcStudentId, pickupStop: 'Rond Point' }),
    });
    assert.strictEqual(trAlloc.status, 201);

    const disableLib = await req('/school/modules', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ libraryEnabled: false }),
    });
    assert.strictEqual(disableLib.status, 200);
    const blockedLibAdd = await req('/school/library/books', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ title: 'Blocked While Disabled' }),
    });
    assert.strictEqual(blockedLibAdd.status, 403, 'Library writes must be blocked when module is disabled');

    // 36. Bilingual 26 Public Pages Inventory Check
    const defaultPages26 = getDefaultPublicPagesForSchool({ id: schoolAId, name: 'Horizon Bilingual College', country: 'CM', city: 'Douala' });
    assert(defaultPages26.length >= 26, `Expected >= 26 bilingual public pages, got ${defaultPages26.length}`);

    // 37. Super Admin SaaS Settings, Mobile Money Config, Plan CRUD & Dynamic Public Portal
    const putSaasSet = await req('/saas/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({
        platform_name: 'KRR GLOBAL SaaS',
        mtn_momo_enabled: true,
        mtn_momo_number: '+237677998877',
        mtn_momo_account_name: 'KRR Billing Ltd',
        orange_money_enabled: true,
        orange_money_number: '+237699112233',
        orange_money_account_name: 'KRR Billing OM',
        seo_title: 'KRR GLOBAL Commercial SaaS Platform',
        adsense_enabled: true,
        adsense_publisher_id: 'ca-pub-9876543210987654',
      }),
    });
    assert.strictEqual(putSaasSet.status, 200);

    const pubPortal = await req('/public/saas-portal');
    assert.strictEqual(pubPortal.status, 200);
    const pubSettings = pubPortal.json.settings as {
      platform_name: string;
      mtn_momo_number: string;
      seo_title: string;
      adsense_publisher_id: string;
    };
    assert.strictEqual(pubSettings.platform_name, 'KRR GLOBAL SaaS');
    assert.strictEqual(pubSettings.mtn_momo_number, '+237677998877');
    assert.strictEqual(pubSettings.seo_title, 'KRR GLOBAL Commercial SaaS Platform');
    assert.strictEqual(pubSettings.adsense_publisher_id, 'ca-pub-9876543210987654');

    const createPlanRes = await req('/saas/plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({
        code: 'TINY_STARTER',
        name_en: 'Tiny Starter Plan',
        name_fr: 'Pack Démarrage',
        billing_period: 'MONTHLY',
        duration_days: 30,
        price: 45000,
        currency: 'XAF',
        max_students: 1,
        max_staff: 2,
        storage_limit_mb: 512,
        allowed_modules: { admissions: true, fees: true, academics: true, library: false },
        features: ['Up to 1 student', 'Up to 2 staff accounts'],
        grace_period_days: 0,
        expired_mode: 'READ_ONLY',
      }),
    });
    assert.strictEqual(createPlanRes.status, 201);
    const tinyPlanId = (createPlanRes.json.plan as { id: number }).id;

    const patchPlanRes = await req(`/saas/plans/${tinyPlanId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ price: 50000, description_en: 'Updated starter description' }),
    });
    assert.strictEqual(patchPlanRes.status, 200);
    assert.strictEqual((patchPlanRes.json.plan as { price: number }).price, 50000);

    // Create & delete a disposable plan cleanly
    const tempPlanRes = await req('/saas/plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ code: 'DISPOSABLE_PLAN', name_en: 'Disposable', price: 10000 }),
    });
    assert.strictEqual(tempPlanRes.status, 201);
    const delTempPlan = await req(`/saas/plans/${(tempPlanRes.json.plan as { id: number }).id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${superToken}` },
    });
    assert.strictEqual(delTempPlan.status, 200);
    assert.strictEqual(delTempPlan.json.deleted, true);

    // 38. Strict 7-Step Onboarding Workflow & Payment Verification Control
    const appRes = await req('/public/school-applications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planId: tinyPlanId,
        schoolName: 'St. Jude Polytechnic',
        schoolType: 'TECHNICAL_SECONDARY',
        city: 'Bafoussam',
        country: 'CM',
        schoolPhone: '+237675551122',
        adminFullName: 'Director Jude',
        adminEmail: 'jude@stjude.test',
        adminPhone: '+237675551122',
        password: 'JudePassword123!',
      }),
    });
    assert.strictEqual(appRes.status, 201);
    assert.strictEqual(appRes.json.status, 'PENDING_PAYMENT');
    const judeAppId = Number(appRes.json.id);
    const judeAppNum = String(appRes.json.applicationNumber);

    // Pending school admin CANNOT sign in before Super Admin confirms payment
    const prematureLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'jude@stjude.test', password: 'JudePassword123!' }),
    });
    assert.strictEqual(prematureLogin.status, 401, 'Pending school admin must not log in before Super Admin confirmation');

    const pngBytes = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );

    // Upload supporting authorization doc
    const docFd = new FormData();
    docFd.append('adminEmail', 'jude@stjude.test');
    docFd.append('docType', 'AUTHORIZATION_LETTER');
    docFd.append('file', new Blob([pngBytes], { type: 'image/png' }), 'ministry_auth.png');
    const docUpload = await fetch(`${base}/public/school-applications/${judeAppNum}/documents`, {
      method: 'POST',
      body: docFd,
    });
    assert.strictEqual(docUpload.status, 201);

    // Upload first Mobile Money proof
    const proofFd1 = new FormData();
    proofFd1.append('adminEmail', 'jude@stjude.test');
    proofFd1.append('paymentMethod', 'MTN_MOMO');
    proofFd1.append('amountSubmitted', '50000');
    proofFd1.append('transactionRef', 'SAAS-MOMO-001');
    proofFd1.append('paymentDate', '2026-09-01');
    proofFd1.append('senderNumber', '+237675551122');
    proofFd1.append('proof', new Blob([pngBytes], { type: 'image/png' }), 'momo_proof.png');
    const proofUp1 = await fetch(`${base}/public/school-applications/${judeAppNum}/payment-proof`, {
      method: 'POST',
      body: proofFd1,
    });
    assert.strictEqual(proofUp1.status, 201);
    const proofJson1 = (await proofUp1.json()) as { status: string };
    assert.strictEqual(proofJson1.status, 'PAYMENT_UNDER_REVIEW');

    // Duplicate transaction ref rejected (409)
    const proofFdDup = new FormData();
    proofFdDup.append('adminEmail', 'jude@stjude.test');
    proofFdDup.append('paymentMethod', 'MTN_MOMO');
    proofFdDup.append('amountSubmitted', '50000');
    proofFdDup.append('transactionRef', 'SAAS-MOMO-001');
    proofFdDup.append('proof', new Blob([pngBytes], { type: 'image/png' }), 'dup.png');
    const proofDupRes = await fetch(`${base}/public/school-applications/${judeAppNum}/payment-proof`, {
      method: 'POST',
      body: proofFdDup,
    });
    assert.strictEqual(proofDupRes.status, 409, 'Duplicate Mobile Money transaction reference must be rejected');

    // Tracker requires matching email
    const badTrack = await req('/public/school-applications/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applicationNumber: judeAppNum, adminEmail: 'wrong@email.test' }),
    });
    assert.strictEqual(badTrack.status, 404);
    const goodTrack = await req('/public/school-applications/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applicationNumber: judeAppNum, adminEmail: 'jude@stjude.test' }),
    });
    assert.strictEqual(goodTrack.status, 200);
    assert.strictEqual((goodTrack.json.submissions as Array<unknown>).length, 1);

    // Super Admin Request Info -> Reject -> Applicant uploads corrected proof -> Super Admin Confirm & Activate
    const reqInfoRes = await req(`/saas/applications/${judeAppId}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ action: 'REQUEST_INFO', reasonOrNote: 'Please confirm MoMo sender name' }),
    });
    assert.strictEqual(reqInfoRes.status, 200);
    assert.strictEqual(reqInfoRes.json.status, 'ADDITIONAL_INFO_REQUIRED');

    const rejectRes = await req(`/saas/applications/${judeAppId}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ action: 'REJECT', reasonOrNote: 'Wrong transaction amount screenshot' }),
    });
    assert.strictEqual(rejectRes.status, 200);
    assert.strictEqual(rejectRes.json.status, 'PAYMENT_REJECTED');

    // Applicant re-submits valid proof
    const proofFd2 = new FormData();
    proofFd2.append('adminEmail', 'jude@stjude.test');
    proofFd2.append('paymentMethod', 'ORANGE_MONEY');
    proofFd2.append('amountSubmitted', '50000');
    proofFd2.append('transactionRef', 'SAAS-OM-002');
    proofFd2.append('senderNumber', '+237695551122');
    proofFd2.append('proof', new Blob([pngBytes], { type: 'image/png' }), 'om_proof.png');
    const proofUp2 = await fetch(`${base}/public/school-applications/${judeAppNum}/payment-proof`, {
      method: 'POST',
      body: proofFd2,
    });
    assert.strictEqual(proofUp2.status, 201);

    const activateRes = await req(`/saas/applications/${judeAppId}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ action: 'CONFIRM_ACTIVATE', confirmedAmount: 50000, reasonOrNote: 'Verified in Orange Money statement' }),
    });
    assert.strictEqual(activateRes.status, 200);
    assert.strictEqual(activateRes.json.status, 'ACTIVE');
    const judeSchoolId = Number(activateRes.json.schoolId);

    // Calling CONFIRM_ACTIVATE a second time must be blocked (409) to avoid duplicate school creation
    const dupActivate = await req(`/saas/applications/${judeAppId}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ action: 'CONFIRM_ACTIVATE' }),
    });
    assert.strictEqual(dupActivate.status, 409, 'Double activation of same application must return 409');

    // Linked plan cannot be hard deleted -> safely archived instead
    const archiveLinkedPlan = await req(`/saas/plans/${tinyPlanId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${superToken}` },
    });
    assert.strictEqual(archiveLinkedPlan.status, 200);
    assert.strictEqual(archiveLinkedPlan.json.archived, true);

    // Activated School Owner can now sign in!
    const judeLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'jude@stjude.test', password: 'JudePassword123!' }),
    });
    assert.strictEqual(judeLogin.status, 200);
    const judeToken = String(judeLogin.json.token);

    // 39. Quota Enforcement, Plan Module Gating, Expiry/Suspension & Renewal Upgrade
    // Library module is disabled on TINY_STARTER -> 403
    const blockedLibByPlan = await req('/school/library/books', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judeToken}` },
      body: JSON.stringify({ title: 'Blocked By Plan' }),
    });
    assert.strictEqual(blockedLibByPlan.status, 403, 'Modules disabled by subscription plan must return 403');

    // Staff quota: max_staff = 2 (Owner = 1, 1st added staff = 2 -> OK; 2nd added staff = 3 -> 402)
    const judeStaff1 = await req('/school/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judeToken}` },
      body: JSON.stringify({ fullName: 'Bursar Paul', email: 'paul@stjude.test', role: 'bursar', password: 'Password123!' }),
    });
    assert.strictEqual(judeStaff1.status, 201);
    const judeStaff2 = await req('/school/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judeToken}` },
      body: JSON.stringify({ fullName: 'Extra Staff', email: 'extra@stjude.test', role: 'teacher', password: 'Password123!' }),
    });
    assert.strictEqual(judeStaff2.status, 402, 'Exceeding plan max_staff must return 402');

    // Student quota: max_students = 1
    const judeAcadCfg = await req('/school/academics-config', { headers: { Authorization: `Bearer ${judeToken}` } });
    const judeClassId = ((judeAcadCfg.json.classes as Array<{ id: number }>)[0]).id;
    const judeStu1 = await req('/students/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judeToken}` },
      body: JSON.stringify({
        studentFullName: 'First St Jude Student',
        classId: judeClassId,
        parentFullName: 'Parent One',
        parentEmail: 'p1@stjude.test',
        parentPhone: '+237670101010',
        parentPassword: 'Password123!',
      }),
    });
    assert.strictEqual(judeStu1.status, 201);

    const judeStu2 = await req('/students/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judeToken}` },
      body: JSON.stringify({
        studentFullName: 'Second St Jude Student',
        classId: judeClassId,
        parentFullName: 'Parent Two',
        parentEmail: 'p2@stjude.test',
        parentPhone: '+237670202020',
        parentPassword: 'Password123!',
      }),
    });
    assert.strictEqual(judeStu2.status, 402, 'Exceeding plan max_students must return 402');

    // Tenant submits self-renewal / upgrade proof to STANDARD_BILINGUAL
    const allPlansRes = await req('/saas/plans', { headers: { Authorization: `Bearer ${superToken}` } });
    const stdPlan = (allPlansRes.json.plans as Array<{ id: number; code: string; price: number }>).find(
      (p) => p.code === 'STANDARD_BILINGUAL'
    )!;
    const renewFd = new FormData();
    renewFd.append('planId', String(stdPlan.id));
    renewFd.append('purpose', 'UPGRADE');
    renewFd.append('paymentMethod', 'MTN_MOMO');
    renewFd.append('amountSubmitted', String(stdPlan.price));
    renewFd.append('transactionRef', 'SAAS-UPG-009');
    renewFd.append('senderNumber', '+237675551122');
    renewFd.append('proof', new Blob([pngBytes], { type: 'image/png' }), 'upgrade.png');
    const renewSubmitRes = await fetch(`${base}/school/subscription/renewal-proof`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${judeToken}` },
      body: renewFd,
    });
    assert.strictEqual(renewSubmitRes.status, 201);

    // Expire school -> check status blocks writes -> Super Admin approves upgrade -> writes & higher quota succeed
    const expireRes = await req(`/saas/schools/${judeSchoolId}/subscription-action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ action: 'EXPIRE', notes: 'Test expiry enforcement' }),
    });
    assert.strictEqual(expireRes.status, 200);

    const judeSubCheck = await req('/school/subscription', { headers: { Authorization: `Bearer ${judeToken}` } });
    assert.strictEqual(judeSubCheck.json.effectiveStatus, 'EXPIRED');
    const pendingRenewalId = (judeSubCheck.json.payments as Array<{ id: number }>)[0].id;

    const upgradeApprove = await req(`/saas/schools/${judeSchoolId}/subscription-action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({
        action: 'CHANGE_PLAN',
        planId: stdPlan.id,
        paymentSubmissionId: pendingRenewalId,
        confirmedAmount: stdPlan.price,
        notes: 'Verified upgrade MoMo payment',
      }),
    });
    assert.strictEqual(upgradeApprove.status, 200);
    assert.strictEqual(upgradeApprove.json.status, 'ACTIVE');

    const judeStu2AfterUpgrade = await req('/students/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judeToken}` },
      body: JSON.stringify({
        studentFullName: 'Second St Jude Student',
        classId: judeClassId,
        parentFullName: 'Parent Two',
        parentEmail: 'p2@stjude.test',
        parentPhone: '+237670202020',
        parentPassword: 'Password123!',
      }),
    });
    assert.strictEqual(judeStu2AfterUpgrade.status, 201, 'Upgraded plan should allow enrolling additional students');

    // 40. Public SaaS Storefront & Super Admin Hygiene Checks
    const saasPanelSrc = fs.readFileSync(path.join(origCwd, 'src/components/admin/SaasPlatformPanel.tsx'), 'utf8');
    assert(!saasPanelSrc.includes('adsbygoogle'), 'Super Admin SaaS panel must never render ads');
    assert(
      !publicSrc.includes('php-core/public/install.php') && !publicSrc.includes('Multi-Platform Deployment Targets'),
      'Public homepage must remain commercial SaaS focused without developer deployment guides'
    );

    // 41. Section 12: Teacher Provisioning, Account Controls, Password Reset, Dedicated Teacher Marks Workflow & Digital Report Cards
    const teacherSelfProvBlock = await req('/school/teachers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({ fullName: 'Rogue Teacher', email: 'rogue@horizon.test', password: 'Password123!' }),
    });
    assert.strictEqual(teacherSelfProvBlock.status, 403, 'Teachers cannot provision teacher accounts');

    const unauthProvBlock = await req('/school/teachers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Unauth Teacher', email: 'unauth@horizon.test', password: 'Password123!' }),
    });
    assert.strictEqual(unauthProvBlock.status, 401, 'Unauthenticated users cannot provision teachers');

    const provTeacherRes = await req('/school/teachers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        fullName: 'Prof. Claire Ndongo',
        email: 'claire.ndongo@horizon.test',
        phone: '+237677112233',
        password: 'TeacherInit123!',
        teacherIdNumber: 'TCH-2026-888',
        specialization: 'Sciences & Physics',
        qualifications: 'DIPET II',
        assignments: [
          {
            classId: form4Class.id,
            subjectId: physicsId,
            academicYearId: yearId,
            term: 'Term 2',
            marksDeadline: '2026-12-20',
          },
        ],
      }),
    });
    assert.strictEqual(provTeacherRes.status, 201, 'Admin teacher provisioning must succeed');
    const claireId = Number(provTeacherRes.json.id);
    assert.strictEqual(provTeacherRes.json.teacherIdNumber, 'TCH-2026-888');

    // Login as Claire -> check dashboard scoping -> reset password by admin -> old token revoked -> login new password
    const claireLogin1 = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'claire.ndongo@horizon.test', password: 'TeacherInit123!' }),
    });
    assert.strictEqual(claireLogin1.status, 200);
    const claireToken1 = String(claireLogin1.json.token);

    const claireDash1 = await req('/teacher/dashboard', { headers: { Authorization: `Bearer ${claireToken1}` } });
    assert.strictEqual(claireDash1.status, 200);
    const assignedClassIds = (claireDash1.json.classes as Array<{ id: number }>).map((c) => c.id);
    assert(assignedClassIds.includes(form4Class.id), 'Claire must see assigned Form 4 class');
    assert(!assignedClassIds.includes(year1Tech.id), 'Claire must NOT see unassigned Year 1 Technical class');

    // Reset password securely
    const adminResetPw = await req(`/school/teachers/${claireId}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ newPassword: 'TeacherNewPass456!' }),
    });
    assert.strictEqual(adminResetPw.status, 200);

    const oldTokenCheck = await req('/teacher/dashboard', { headers: { Authorization: `Bearer ${claireToken1}` } });
    assert.strictEqual(oldTokenCheck.status, 401, 'Admin password reset must revoke active teacher sessions');

    // Suspend & verify login fails, then reactivate
    const suspendRes = await req(`/school/teachers/${claireId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ status: 'SUSPENDED' }),
    });
    assert.strictEqual(suspendRes.status, 200);

    const blockedLoginSuspended = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'claire.ndongo@horizon.test', password: 'TeacherNewPass456!' }),
    });
    assert.strictEqual(blockedLoginSuspended.status, 403, 'Suspended teacher must be blocked from login');

    const reactivateRes = await req(`/school/teachers/${claireId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ status: 'ACTIVE', fullName: 'Prof. Claire Ndongo-Mbarga' }),
    });
    assert.strictEqual(reactivateRes.status, 200);

    const claireLogin2 = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'claire.ndongo@horizon.test', password: 'TeacherNewPass456!' }),
    });
    assert.strictEqual(claireLogin2.status, 200);
    const claireToken2 = String(claireLogin2.json.token);

    // Teacher RBAC: blocked from reading or entering marks for unassigned class
    const unauthMarksFetch = await req(`/teacher/marks?classId=${year1Tech.id}&subjectId=${masonryId}&term=Term%202`, {
      headers: { Authorization: `Bearer ${claireToken2}` },
    });
    assert.strictEqual(unauthMarksFetch.status, 403, 'Teacher cannot access marks sheet of unassigned class');

    // Teacher loads assigned marks sheet, saves DRAFT with CA + Class Test + Assignment + Exam + comment
    const authMarksFetch = await req(`/teacher/marks?classId=${form4Class.id}&subjectId=${physicsId}&term=Term%202`, {
      headers: { Authorization: `Bearer ${claireToken2}` },
    });
    assert.strictEqual(authMarksFetch.status, 200);

    const saveDraftMarks = await req('/teacher/marks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${claireToken2}` },
      body: JSON.stringify({
        classId: form4Class.id,
        subjectId: physicsId,
        academicYearId: yearId,
        term: 'Term 2',
        submitNow: false,
        entries: [
          {
            studentId: sciStudentId,
            assessmentType: 'TERM_COMPOSITE',
            caScore: 15,
            classTestScore: 16,
            assignmentScore: 17,
            practicalScore: 0,
            examScore: 16,
            maxScore: 20,
            assessmentDate: '2026-12-10',
            remarks: 'Consistent analytical progress',
          },
        ],
      }),
    });
    assert.strictEqual(saveDraftMarks.status, 201);
    assert.strictEqual(saveDraftMarks.json.submissionStatus, 'DRAFT');

    // Submit batch to Admin
    const submitBatch = await req('/teacher/marks/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${claireToken2}` },
      body: JSON.stringify({ classId: form4Class.id, subjectId: physicsId, academicYearId: yearId, term: 'Term 2' }),
    });
    assert.strictEqual(submitBatch.status, 200);
    assert.strictEqual(submitBatch.json.submissionStatus, 'SUBMITTED');

    // Admin monitors progress, returns for correction -> teacher updates -> resubmits -> Admin publishes
    const adminProgress = await req(`/school/marks-submissions?classId=${form4Class.id}&term=Term%202`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(adminProgress.status, 200);
    assert((adminProgress.json.entries as Array<{ submission_status: string }>).some((e) => e.submission_status === 'SUBMITTED'));

    const returnMarks = await req('/school/marks-submissions/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        action: 'RETURN_FOR_CORRECTION',
        classId: form4Class.id,
        subjectId: physicsId,
        academicYearId: yearId,
        term: 'Term 2',
        note: 'Verify practical weighting entry',
      }),
    });
    assert.strictEqual(returnMarks.status, 200);
    assert.strictEqual(returnMarks.json.status, 'RETURNED_FOR_CORRECTION');

    const resubmitMarks = await req('/teacher/marks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${claireToken2}` },
      body: JSON.stringify({
        classId: form4Class.id,
        subjectId: physicsId,
        academicYearId: yearId,
        term: 'Term 2',
        submitNow: true,
        entries: [
          {
            studentId: sciStudentId,
            assessmentType: 'TERM_COMPOSITE',
            caScore: 16,
            classTestScore: 17,
            assignmentScore: 17,
            practicalScore: 15,
            examScore: 17,
            maxScore: 20,
            assessmentDate: '2026-12-11',
            remarks: 'Excellent term mastery',
          },
        ],
      }),
    });
    assert.strictEqual(resubmitMarks.status, 201);
    assert.strictEqual(resubmitMarks.json.submissionStatus, 'SUBMITTED');

    const publishMarks = await req('/school/marks-submissions/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        action: 'PUBLISH',
        classId: form4Class.id,
        subjectId: physicsId,
        academicYearId: yearId,
        term: 'Term 2',
        note: 'Verified and approved for Term 2 report cards',
      }),
    });
    assert.strictEqual(publishMarks.status, 200);
    assert.strictEqual(publishMarks.json.status, 'PUBLISHED');

    // Digital Report Card JSON + PDF reflect new marks & remarks, plus teacher/class report cards endpoint
    const classRcs = await req(`/school/classes/${form4Class.id}/report-cards?term=Term%202`, {
      headers: { Authorization: `Bearer ${claireToken2}` },
    });
    assert.strictEqual(classRcs.status, 200);
    assert((classRcs.json.reportCards as Array<{ studentId: number; publishedCount: number }>).some((c) => c.studentId === sciStudentId && c.publishedCount >= 1));

    const sciRcPdf = await fetch(`${base}/students/${sciStudentId}/report-card?term=Term%202&format=pdf`, {
      headers: { Authorization: `Bearer ${claireToken2}` },
    });
    assert.strictEqual(sciRcPdf.status, 200);
    assert.strictEqual(sciRcPdf.headers.get('content-type'), 'application/pdf');

    const teacherPortalSrc = fs.readFileSync(path.join(origCwd, 'src/components/TeacherPortal.tsx'), 'utf8');
    const teacherMgmtSrc = fs.readFileSync(path.join(origCwd, 'src/components/admin/TeacherManagementPanel.tsx'), 'utf8');
    assert(!teacherPortalSrc.includes('adsbygoogle') && !teacherMgmtSrc.includes('adsbygoogle'), 'Teacher portals must never render ads');

    // =========================================================================
    // SECTION 42: COMMERCIAL DEVELOPER API MARKETPLACE & /api/v1/* ENDPOINTS
    // =========================================================================
    const apiCatalog = await req('/public/developer-api/catalog');
    assert.strictEqual(apiCatalog.status, 200);
    const apiPlans = apiCatalog.json.plans as Array<{ id: number; code: string; allowed_scopes: string[] }>;
    assert(apiPlans.length >= 3, 'Default commercial API plans must be seeded');
    const proPlan = apiPlans.find((p) => p.code === 'DEV_PRO') || apiPlans[0];

    const openApiRes = await req('/v1/openapi.json');
    assert.strictEqual(openApiRes.status, 200);
    assert.strictEqual(openApiRes.json.openapi, '3.1.0');

    // Developer registers & submits Mobile Money order with proof file
    const devReg = await req('/developer/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Dev Partner One',
        companyName: 'EduSync Africa',
        email: 'dev1@edusync.test',
        phone: '+237677990011',
        websiteUrl: 'https://edusync.example.org',
        intendedUseCase: 'University integration & fee verification portal',
        password: 'DevPassword123!',
      }),
    });
    assert.strictEqual(devReg.status, 201, 'Developer registration failed');
    const devToken = String(devReg.json.token);

    const orderForm = new FormData();
    orderForm.append('planId', String(proPlan.id));
    orderForm.append('paymentMethod', 'MTN_MOMO');
    orderForm.append('transactionRef', 'DEV.MOMO.2026.0001');
    orderForm.append('senderNumber', '+237677990011');
    orderForm.append('paymentDate', '2026-12-12');
    orderForm.append('proofFile', new Blob([validPng], { type: 'image/png' }), 'api_proof.png');
    const ordRes = await fetch(`${base}/developer/orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: orderForm,
    });
    const ordJson = (await ordRes.json()) as Record<string, unknown>;
    assert.strictEqual(ordRes.status, 201, 'Developer API order submission failed');
    const devOrderId = Number(ordJson.id);

    // Duplicate transaction ref must be rejected (409)
    const dupOrdForm = new FormData();
    dupOrdForm.append('planId', String(proPlan.id));
    dupOrdForm.append('paymentMethod', 'MTN_MOMO');
    dupOrdForm.append('transactionRef', 'DEV.MOMO.2026.0001');
    const dupOrdRes = await fetch(`${base}/developer/orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: dupOrdForm,
    });
    assert.strictEqual(dupOrdRes.status, 409, 'Duplicate developer transaction ref must return 409');

    // Non-super-admin RBAC must be blocked from reviewing API orders
    const unauthOverview = await req('/saas/developer-api/overview', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(unauthOverview.status, 403, 'School admin must not access Super Admin API marketplace');

    // Super Admin approves order -> activates developer API subscription
    const approveOrder = await req(`/saas/developer-api/orders/${devOrderId}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ action: 'APPROVE', reviewNote: 'MoMo payment confirmed.' }),
    });
    assert.strictEqual(approveOrder.status, 200);
    const devSubId = Number(approveOrder.json.subscriptionId);

    // Developer issues read-only key first (no admissions:write scope)
    const keyCreate1 = await req('/developer/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        subscriptionId: devSubId,
        keyName: 'Read-Only Key',
        scopes: ['usage:read', 'schools:read', 'academics:read', 'fees:read', 'verify:read'],
      }),
    });
    assert.strictEqual(keyCreate1.status, 201);
    const key1Id = Number(keyCreate1.json.id);
    const rawKey1 = String(keyCreate1.json.apiKey);
    assert(rawKey1.startsWith('krr_live_'), 'Issued API key must start with krr_live_');

    // Verify dashboard masks key and never returns rawKey1 again
    const devDash = await req('/developer/dashboard', { headers: { Authorization: `Bearer ${devToken}` } });
    assert.strictEqual(devDash.status, 200);
    assert(!devDash.text.includes(rawKey1), 'Raw API key must never be stored or re-exposed after issuance');

    // Consume live /api/v1/* endpoints with X-API-Key
    const v1Usage = await req('/v1/account/usage', { headers: { 'X-API-Key': rawKey1 } });
    assert.strictEqual(v1Usage.status, 200);
    assert(v1Usage.headers.get('x-ratelimit-limit'), 'X-RateLimit-Limit header required');
    assert(v1Usage.headers.get('x-quota-remaining'), 'X-Quota-Remaining header required');

    const v1Schools = await req('/v1/schools', { headers: { 'X-API-Key': rawKey1 } });
    assert.strictEqual(v1Schools.status, 200);
    const v1SchoolSlug = String(((v1Schools.json.schools as Array<{ slug: string }>)[0] || {}).slug || '');
    assert(v1SchoolSlug.length > 0);

    const v1Struct = await req(`/v1/schools/${v1SchoolSlug}/structure`, { headers: { 'X-API-Key': rawKey1 } });
    assert.strictEqual(v1Struct.status, 200);
    assert(Array.isArray(v1Struct.json.classes));

    const v1Fee = await req(`/v1/schools/${v1SchoolSlug}/fee-schedule`, { headers: { 'X-API-Key': rawKey1 } });
    assert.strictEqual(v1Fee.status, 200);

    const v1VerifyRcp = await req(`/v1/verify/receipt/${verificationCode}`, { headers: { 'X-API-Key': rawKey1 } });
    assert.strictEqual(v1VerifyRcp.status, 200);
    assert.strictEqual(v1VerifyRcp.json.verified, true);

    // Missing scope must be rejected (403)
    const blockedWrite = await req('/v1/admissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': rawKey1 },
      body: JSON.stringify({
        schoolSlug: v1SchoolSlug,
        studentFullName: 'Scope Blocked Student',
        parentFullName: 'Test Parent',
        parentEmail: 'scope@test.org',
        parentPhone: '+237670000999',
      }),
    });
    assert.strictEqual(blockedWrite.status, 403, 'Key without admissions:write must receive 403');

    // Issue second key with admissions:write -> submit admission via /api/v1/admissions
    const keyCreate2 = await req('/developer/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        subscriptionId: devSubId,
        keyName: 'Write Admissions Key',
        scopes: ['usage:read', 'admissions:write'],
      }),
    });
    assert.strictEqual(keyCreate2.status, 201);
    const rawKey2 = String(keyCreate2.json.apiKey);

    const v1Admission = await req('/v1/admissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rawKey2}` },
      body: JSON.stringify({
        schoolSlug: v1SchoolSlug,
        studentFullName: 'API Enrolled Student',
        gender: 'Female',
        parentFullName: 'API Guardian',
        parentEmail: 'apiguardian@test.org',
        parentPhone: '+237670008888',
      }),
    });
    assert.strictEqual(v1Admission.status, 201, 'Programmatic admission via /api/v1/admissions failed');
    assert.strictEqual(v1Admission.json.status, 'SUBMITTED');

    // Key rotation invalidates old key & authorizes new rotated key
    const rotRes = await req(`/developer/keys/${key1Id}/rotate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.strictEqual(rotRes.status, 200);
    const rotatedKey1 = String(rotRes.json.apiKey);
    assert.notStrictEqual(rotatedKey1, rawKey1);

    const oldKeyRejected = await req('/v1/schools', { headers: { 'X-API-Key': rawKey1 } });
    assert.strictEqual(oldKeyRejected.status, 401, 'Old rotated API key must immediately fail');

    const newKeyAccepted = await req('/v1/schools', { headers: { 'X-API-Key': rotatedKey1 } });
    assert.strictEqual(newKeyAccepted.status, 200, 'Rotated API key must authenticate');

    // Super Admin revokes key -> blocks immediately
    const adminRevoke = await req(`/saas/developer-api/keys/${key1Id}/revoke`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superToken}` },
    });
    assert.strictEqual(adminRevoke.status, 200);

    const revokedKeyRejected = await req('/v1/schools', { headers: { 'X-API-Key': rotatedKey1 } });
    assert.strictEqual(revokedKeyRejected.status, 401, 'Revoked API key must immediately fail');

    // School announcements GET/POST/DELETE check (prevents undefined announcements array crash)
    const annCreate = await req('/school/announcements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ title: 'Term 2 Closing Notice', body: 'Closing ceremony on Friday.', isPublic: true }),
    });
    assert.strictEqual(annCreate.status, 201);
    const annId = Number(annCreate.json.id);

    const annList = await req('/school/announcements', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(annList.status, 200);
    assert(Array.isArray(annList.json.announcements), 'GET /school/announcements must return announcements array');
    assert((annList.json.announcements as Array<{ id: number }>).some((a) => a.id === annId));

    const annDel = await req(`/school/announcements/${annId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(annDel.status, 200);

    // Ensure Developer API UI modules contain zero ad code
    const devPortalSrc = fs.readFileSync(path.join(origCwd, 'src/components/DeveloperApiPortal.tsx'), 'utf8');
    const devAdminSrc = fs.readFileSync(path.join(origCwd, 'src/components/admin/DeveloperApiAdminPanel.tsx'), 'utf8');
    assert(!devPortalSrc.includes('adsbygoogle') && !devAdminSrc.includes('adsbygoogle'), 'Developer API views must never render ads');

    // 43. WordPress Bridge & Non-Destructive Snapshot Export Verification
    const wpManifest = await req('/wp-bridge/manifest');
    assert.strictEqual(wpManifest.status, 200);
    assert.strictEqual(wpManifest.json.platform, 'KRR GLOBAL');

    const wpSnapDenied = await req('/wp-bridge/export-snapshot', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(wpSnapDenied.status, 403, 'School owner must not export platform-wide WP migration snapshot');

    const wpSnapOk = await req('/wp-bridge/export-snapshot', {
      headers: { Authorization: `Bearer ${superToken}` },
    });
    assert.strictEqual(wpSnapOk.status, 200);
    assert(typeof wpSnapOk.json.sha256 === 'string' && wpSnapOk.json.sha256.length === 64, 'WP snapshot export must include SHA-256 digest');
    assert.strictEqual(wpSnapOk.json.nonDestructive, true);

    console.log('ALL KRR GLOBAL CRITICAL ACCEPTANCE TESTS PASSED (SECTIONS 1–43 + WORDPRESS BRIDGE & DEVELOPER API).');
  } finally {
    server.close();
    db.close();
    process.chdir(origCwd);
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

runAcceptanceSuite().catch((err) => {
  console.error('Acceptance test failed:', err);
  process.exit(1);
});
