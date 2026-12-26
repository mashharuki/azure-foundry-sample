#!/usr/bin/env bash
# state 用のストレージも同じ Terraform ルートで管理する。移行は単独で実行する。
set -euo pipefail
# 移行時に作成する設定やバックアップは実行ユーザーだけが読めるようにする。
umask 077
cd "$(dirname "$0")/../infra"
backend=sora-backend.tf.json
marker=.state-transition
fail() { echo "$1" >&2; exit 1; }
[[ ${1:-} == remote || ${1:-} == destroy ]] || fail "remote または destroy を指定してください。"
[[ ! -e $marker ]] || fail "前回の state 移行を確認してください。README の復旧手順を参照してください。"
# 保存先をまとめて削除するため、別の workspace が同居する場合は処理を中断する。
[[ $(terraform workspace show) == default ]] || fail "default workspace 専用です。"
[[ $(terraform workspace list | awk 'NF {n++} END {print n}') == 1 ]] || fail "他の workspace があるため停止しました。"

# state 本文や資格情報を出力せず、移行前後のリソースと出力を比較する。
fingerprint() {
  # JSON のキー順を揃え、移行によって変わり得る管理用メタデータを除いて比較する。
  terraform state pull | jq -esSc 'select(length == 1) | .[0] | select(.resources | length > 0) | {resources,outputs}' | shasum -a 256
}
migrate() {
  local before after
  local config
  if [[ $1 == remote ]]; then
    config=$(terraform output -json state_backend | jq -e 'select(.container_name=="tfstate" and .key=="sora.tfstate" and .use_azuread_auth) | {terraform:{backend:{azurerm:.}}}')
  fi
  before=$(fingerprint)
  # 設定を書き換える前に照合用の値を残す。途中で停止した場合は、次回の実行を止めて手動確認を促す。
  printf '%s\n' "$before" > "$marker"
  if [[ $1 == remote ]]; then
    printf '%s\n' "$config" > "$backend"
  else
    # 元の接続情報は .terraform に残り、init がそこからローカルへコピーする。
    mv "$backend" "$backend.tfstate.backup"
  fi
  # Terraform の移行確認でコピー元とコピー先を確認する。照合が成功するまでマーカーは消さない。
  terraform init -migrate-state
  after=$(fingerprint)
  [[ $before == "$after" ]] || fail "移行結果が一致しません。削除せずに停止します。"
  unlink "$marker"
}

if [[ $1 == remote ]]; then
  [[ ! -e $backend ]] || fail "リモート設定が既にあります。"
  migrate remote
  exit 0
fi

resources=$(terraform state list)
# 配信設定を作った場合は GitHub 側も削除対象になる。移行を始める前に認証情報の有無を確認する。
if [[ $resources == *github_actions_variable.chat* && -z ${GITHUB_TOKEN:-} ]]; then
  fail "GitHub の変数を削除するため、構築時と同じ権限の GITHUB_TOKEN を設定してください。"
fi
if [[ -e $backend ]]; then
  jq -e '.terraform.backend.azurerm' "$backend" >/dev/null
  # リモートのまま保存先を削除すると、その後の削除結果を書き込めない。先にローカルへ戻す。
  migrate local
fi
# 未知の backend や空の state から誤って削除を進めない。
[[ -f terraform.tfstate ]] || fail "ローカル state がありません。"
if [[ -f .terraform/terraform.tfstate ]]; then
  jq -e '(.backend.type // "local") == "local"' .terraform/terraform.tfstate >/dev/null || fail "ローカル backend を確認できません。"
fi
resources=$(terraform state list)
grep -Eq '^(azurerm_resource_group.sample|module.state.azurerm_storage_account.state|azuread_application.(api|spa))$' <<< "$resources" || fail "検証環境の state が見つかりません。"
# Terraform の確認画面で全削除対象を確認する。自動承認は行わない。
terraform destroy -parallelism=1
# state が空でもサービス側の論理削除は残り得る。Azure 側の確認方法は README の削除手順を参照する。
remaining=$(terraform state list)
[[ -z $remaining ]] || fail "state にリソースが残っています。"
echo "Terraform の管理対象は 0 件です。"
