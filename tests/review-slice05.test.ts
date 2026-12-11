import { beforeEach, describe, it, expect } from "vitest";
import { Pool } from "pg";
import { addPerson } from "./helpers/progression";
import { createPosition, updatePosition, recordAppointment, archivePosition } from "@/lib/progression/positions";
import { archiveMember } from "@/lib/progression/archival";
import { listPositions, getMemberProfile } from "@/lib/progression/read";

import { resetDb } from "./helpers/db";
beforeEach(resetDb);
const ongoing = {startPrecision:"unknown",endState:"ongoing"};
const dates = (startDate:string,endDate:string) => ({startPrecision:"day",startDate,endState:"ended",endPrecision:"day",endDate});

describe("independent Slice 05 probes", () => {
  it("counts unknown starts, preserves archived seats and hides account state from ordinary holders view", async () => {
    const admin = await addPerson("Review Seat Administrator","administrator");
    const holder = await addPerson("Review Archived Holder");
    const viewer = await addPerson("Review Seat Viewer");
    const positionId = await createPosition(admin,{title:"Review Unknown Seat",seatLimit:1});
    await recordAppointment(admin,{positionId,memberId:holder,...ongoing});
    await archiveMember(admin,holder);
    await expect(recordAppointment(admin,{positionId,memberId:viewer,...ongoing})).rejects.toThrow(/filled/);
    for (const actor of [admin,viewer]) {
      const position = (await listPositions(actor)).positions.find(p=>p.id===positionId);
      expect(position?.currentHolders).toEqual([{memberId:holder,displayName:"Review Archived Holder"}]);
    }
    const multiple = await createPosition(admin,{title:"Review Reduction",seatLimit:2});
    for(const memberId of [viewer,holder]) await recordAppointment(admin,{positionId:multiple,memberId,...ongoing});
    await expect(updatePosition(admin,{id:multiple,title:"Review Reduction",seatLimit:1})).rejects.toThrow(/More current holders/);
  });
  it("rejects simultaneous historical overload but allows uncertainty and disjoint pairwise intersections", async () => {
    const admin = await addPerson("Review Historical Administrator","administrator");
    const ids = await Promise.all(["One","Two","Three","Four","Five"].map(n=>addPerson("Review Historical "+n)));
    const positionId = await createPosition(admin,{title:"Review historical capacity",seatLimit:2});
    const historical = (i:number,start:string,end:string) => recordAppointment(admin,{positionId,memberId:ids[i],...dates(start,end)});
    await historical(0,"2024-02-20","2024-03-09");
    await historical(1,"2024-03-09","2024-03-20");
    await historical(2,"2024-02-25","2024-03-19");
    await expect(historical(3,"2024-02-28","2024-03-12")).rejects.toThrow(/exceed/);
    await recordAppointment(admin,{positionId,memberId:ids[4],startPrecision:"unknown",endState:"ended",endPrecision:"unknown"});
  });
  it("serializes two unknown-start appointments for one remaining seat", async () => {
    const admin = await addPerson("Review Race Administrator","administrator");
    const a = await addPerson("Review Race A");
    const b = await addPerson("Review Race B");
    for(let i=0;i<10;i++){
      const positionId = await createPosition(admin,{title:"Review Seat Race "+i,seatLimit:1});
      const outcomes = await Promise.allSettled([a,b].map(memberId=>recordAppointment(admin,{positionId,memberId,...ongoing})));
      expect(outcomes.filter(o=>o.status==="fulfilled")).toHaveLength(1);
      expect(outcomes.find(o=>o.status==="rejected")).toMatchObject({reason:{message:expect.stringMatching(/filled/)}});
    }
  });
  it("rejects position archival after the actor loses authority while queued on the position row", async () => {
    const admin = await addPerson("Review Revoker","administrator");
    const actor = await addPerson("Review Revoked Position Manager","administrator");
    const id = await createPosition(admin,{title:"Review Archival Lock Race",seatLimit:1});
    const pool = new Pool({connectionString:process.env.TEST_DATABASE_URL});
    const blocker = await pool.connect();
    let attempt: Promise<unknown> | undefined;
    try {
      await blocker.query("begin");
      await blocker.query("select id from position where id=$1 for update",[id]);
      attempt = archivePosition(actor,id).then(()=> "archived",error=>error);
      let waiting=false;
      for(let i=0;i<100;i++){
        const r=await pool.query("select 1 from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query ~* 'from .*position.*for update'");
        if(r.rowCount){waiting=true;break;}
        await new Promise(resolve=>setTimeout(resolve,20));
      }
      expect(waiting,"observed row-lock wait").toBe(true);
      await archiveMember(admin,actor);
      await blocker.query("commit");
      const outcome = await attempt;
      const position = await pool.query("select archived_at from position where id=$1",[id]);
      expect({outcome:outcome instanceof Error ? outcome.constructor.name : outcome, archived:position.rows[0].archived_at!==null}).toEqual({outcome:"WorkspaceAccessError",archived:false});
    } finally {
      await blocker.query("rollback");
      await attempt;
      blocker.release();
      await pool.end();
    }
  });
});

it("serializes a limit reduction against a second unknown-start appointment",async()=>{
 const admin=await addPerson("Review Limit Administrator","administrator");
 const a=await addPerson("Review Limit A");
 const b=await addPerson("Review Limit B");
 for(let i=0;i<10;i++){
  const title="Review Limit Race "+i;
  const id=await createPosition(admin,{title,seatLimit:2});
  await recordAppointment(admin,{positionId:id,memberId:a,...ongoing});
  const mutations=[()=>updatePosition(admin,{id,title,seatLimit:1}),()=>recordAppointment(admin,{positionId:id,memberId:b,...ongoing})];
  if(i%2) mutations.reverse();
  const outcomes=await Promise.allSettled(mutations.map(run=>run()));
  expect(outcomes.filter(o=>o.status==="fulfilled")).toHaveLength(1);
  const state=(await listPositions(admin)).positions.find(p=>p.id===id);
  expect(state?.currentHolders.length).toBe(state?.seatLimit);
 }
});

it("rejects a profile change revoked after both permission checks while waiting on the write",async()=>{
 const {setMemberProfile}=await import("@/lib/progression/lifecycle");
 const admin=await addPerson("Review Profile Revoker","administrator");
 const actor=await addPerson("Review Profile Revoked Admin","administrator");
 const subject=await addPerson("Review Profile Subject");
 const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
 const blocker=await pool.connect();
 let attempt:Promise<unknown>|undefined;
 try{
  await blocker.query("begin");
  await blocker.query("lock table member_profile in share mode");
  attempt=setMemberProfile(actor,{memberId:subject,cohortYear:2099,cohortSeason:"fall"}).then(()=>"committed",e=>e.constructor.name);
  let waiting=false;
  for(let i=0;i<100;i++){
   const rows=await pool.query("select 1 from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query ~* 'insert into .*member_profile'");
   if(rows.rowCount){waiting=true;break;}
   await new Promise(resolve=>setTimeout(resolve,20));
  }
  expect(waiting).toBe(true);
  await archiveMember(admin,actor);
  await blocker.query("commit");
  const outcome=await attempt;
  const data=await pool.query("select cohort_year from member_profile where member_id=$1",[subject]);
  const audit=await pool.query("select verb from activity where actor_id=$1 and subject_id=$2",[actor,subject]);
  expect({outcome,profile:data.rows,audit:audit.rows}).toEqual({outcome:"WorkspaceAccessError",profile:[],audit:[]});
 } finally {
  await blocker.query("rollback");
  await attempt;
  blocker.release();
  await pool.end();
 }
});

it("preserves microsecond interval semantics across the TypeScript and SQL comparison boundary",async()=>{
 const {certainCore,relation}=await import("@/lib/progression/temporal");
 const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
 try{
  const result=await pool.query(`
   select '2026-01-01T00:00:00.000001Z'::timestamptz as start,
          '2026-01-01T00:00:00.000002Z'::timestamptz as finish,
          isempty(tstzrange('2026-01-01T00:00:00.000001Z','2026-01-01T00:00:00.000002Z','[)')) as empty
  `);
  const {start,finish,empty}=result.rows[0];
  const interval={start:{precision:"instant" as const,at:start},end:{state:"ended" as const,boundary:{precision:"instant" as const,at:finish}}};
  expect({sqlEmpty:empty,tsEmpty:certainCore(interval)==="empty",tsOverlap:relation(interval,interval)}).toEqual({sqlEmpty:false,tsEmpty:false,tsOverlap:"definite"});
 }finally{await pool.end();}
});

it("does not rewrite a captured microsecond end when correcting the unknown start", async()=>{
 const {correctPeriod}=await import("@/lib/progression/history");
 const admin=await addPerson("Review Precision Administrator","administrator");
 const subject=await addPerson("Review Precision Subject");
 const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
 try{
  const {saveTeam}=await import("@/lib/workspace/service");
  await saveTeam(admin,{name:"Research",slug:"research",description:""});
  const p=await pool.query(`insert into team_membership_period
   (team_id,member_id,start_precision,start_date,end_state,source)
   select id,$1,'day','2024-01-01','ongoing','migration' from team where slug='research' returning id,team_id`,[subject]);
  const {id,team_id}=p.rows[0];
  const r=await pool.query(`insert into team_role_period
   (membership_period_id,team_id,member_id,role,start_precision,end_state,end_precision,end_at,source)
   values($1,$2,$3,'member','unknown','ended','instant','2026-01-01T00:00:00.123456Z','live') returning id`,[id,team_id,subject]);
  const roleId=r.rows[0].id;
  const exact=async()=> (await pool.query("select end_at::text from team_role_period where id=$1",[roleId])).rows[0].end_at;
  const before=await exact();
  await correctPeriod(admin,{scope:"team",kind:"role",id:roleId,startPrecision:"day",startDate:"2024-01-08"});
  expect(await exact()).toEqual(before);
 }finally{await pool.end();}
});

it.each(["vertical role change","vertical removal","project role change","project removal"])("supports %s on rows backfilled by 0013",async scenario=>{
 const {setTeamAccess}=await import("@/lib/authz/team-admin");
 const {saveTeam,saveProject,setProjectMember}=await import("@/lib/workspace/service");
 const admin=await addPerson("Review Backfill Administrator","administrator");
 const subject=await addPerson("Review Backfill Subject");
 const teamId=await saveTeam(admin,{name:"Review Research",slug:"research",description:""});
 const projectId=await saveProject(admin,{name:"Review Backfill Project",teamId,type:"research",status:"active",description:"",dueDate:""});
 const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
 const vertical=scenario.startsWith("vertical");
 const prefix=vertical?"team":"project", scope=vertical?teamId:projectId, role=vertical?"member":"viewer";
 try{
  await pool.query(`insert into ${prefix}_membership (${prefix}_id, member_id, role, joined_at) values($1,$2,$3,'2024-09-03T02:30:00Z')`,[scope,subject,role]);
  const p=await pool.query(`insert into ${prefix}_membership_period (${prefix}_id,member_id,start_precision,start_date,end_state,source)
      values($1,$2,'day','2024-09-02','ongoing','migration') returning id`,[scope,subject]);
  await pool.query(`insert into ${prefix}_role_period (membership_period_id,${prefix}_id,member_id,role,start_precision,end_state,source)
      values($1,$2,$3,$4,'unknown','ongoing','migration')`,[p.rows[0].id,scope,subject,role]);
  const removal=scenario.endsWith("removal");
  const outcome=await (vertical?setTeamAccess(admin,subject,scope,removal?null:"lead"):setProjectMember(admin,scope,subject,removal?"none":"contributor")).then(()=>"committed",e=>e.cause?.constraint??e.constraint??e.message);
  const current=await pool.query(`select role from ${prefix}_membership where ${prefix}_id=$1 and member_id=$2`,[scope,subject]);
  const history=await pool.query(`select end_state,source from ${prefix}_role_period where membership_period_id=$1 and source='migration'`,[p.rows[0].id]);
  expect({outcome,current:current.rows,history:history.rows}).toEqual({outcome:"committed",current:removal?[]:[{role:vertical?"lead":"contributor"}],history:[{end_state:"ended",source:"migration"}]});
 }finally{await pool.end();}
});
