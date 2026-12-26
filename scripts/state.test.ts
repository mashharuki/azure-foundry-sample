import { test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// 一時ディレクトリに仮の CLI とダミー state だけを置く。実プロジェクトと Azure には触れない。
function exercise(scenario:string) {
  const root = mkdtempSync(join(tmpdir(),"sora-state-"));
  const infra = join(root,"infra");
  try {
    mkdirSync(infra);
    mkdirSync(join(root,"scripts"));
    copyFileSync(join(import.meta.dir,"state.sh"),join(root,"scripts/state.sh"));
    writeFileSync(join(infra,"terraform.tfstate"),'{"resources":[{"name":"sample"}],"outputs":{}}');
    writeFileSync(join(root,"terraform"),`#!/usr/bin/env bash
set -eu
case "$*" in
  "workspace show") echo default ;;
  "workspace list") echo '* default' ;;
  "state pull") cat terraform.tfstate ;;
  "output -json state_backend") echo '{"container_name":"tfstate","key":"sora.tfstate","use_azuread_auth":true}' ;;
  "init -migrate-state")
    if [[ -e sora-backend.tf.json ]]; then
      echo remote >> events
    else
      echo local >> events
      case "$SCENARIO" in
        failure) exit 1 ;;
        mismatch) echo '{"resources":[{"name":"unexpected"}]}' > terraform.tfstate ;;
      esac
    fi ;;
  "state list") if [[ ! -e destroyed ]]; then echo azurerm_resource_group.sample; fi ;;
  "destroy -parallelism=1")
    [[ ! -e sora-backend.tf.json && ! -e .state-transition ]]
    echo destroy >> events
    touch destroyed ;;
  *) exit 2 ;;
esac
`,{mode:0o700});
    // 一時ディレクトリの CLI を優先して、移行と削除の順序を events に記録する。
    const run = (command:string) => Bun.spawnSync(["bash","scripts/state.sh",command],{
      cwd:root, env:{PATH:root+":/usr/bin:/bin",SCENARIO:scenario},
    });
    if (scenario !== "local") expect(run("remote").exitCode).toBe(0);
    const result = run("destroy");
    return {status:result.exitCode, events:readFileSync(join(infra,"events"),"utf8").trim(),
      blocked:existsSync(join(infra,".state-transition"))};
  } finally {
    rmSync(root,{recursive:true,force:true});
  }
}

test("リモートからローカルに戻してから削除する", () => {
  expect(exercise("remote")).toEqual({status:0,events:"remote\nlocal\ndestroy",blocked:false});
});
test("ローカルだけの環境も同じコマンドで削除する", () => {
  expect(exercise("local")).toEqual({status:0,events:"destroy",blocked:false});
});
for (const scenario of ["failure","mismatch"]) {
  test("移行エラーまたは内容の不一致で削除を停止する "+scenario, () => {
    const result = exercise(scenario);
    expect(result.events).toBe("remote\nlocal");
    expect(result.status).not.toBe(0);
    expect(result.blocked).toBe(true);
  });
}
