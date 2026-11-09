#!/usr/bin/env bash
# Invoked only by unshare: private user, mount, network and PID namespaces.
set -euo pipefail
task_temp=$1
source_root=$2
node_binary=$3
shift 3
if [[ $(readlink /proc/self/ns/net) == "${LOCAL_CI_PARENT_NET:-}" || -z ${LOCAL_CI_PARENT_NET:-} ]]; then
  echo 'Distinct network namespace required' >&2
  exit 1
fi
ip link set lo up
sandbox_root="$task_temp/fs-root"
mkdir -m 700 "$sandbox_root"
mount --make-rprivate /
mount -t tmpfs -o mode=0755 tmpfs "$sandbox_root"
mount_readonly() {
  local path=$1
  if [[ ! -d "$path" ]]; then echo 'Required tool/cache directory missing' >&2; exit 1; fi
  mkdir -p "$sandbox_root$path"
  mount --bind "$path" "$sandbox_root$path"
  mount -o remount,bind,ro "$sandbox_root$path"
}
for path in /usr /bin /sbin /lib /lib64 /etc/alternatives "$@"; do
  mount_readonly "$path"
done
mkdir -p "$sandbox_root/proc" "$sandbox_root/dev" "$sandbox_root/tmp"
mount -t proc -o nosuid,noexec,nodev proc "$sandbox_root/proc"
mount -t tmpfs -o mode=1777 tmpfs "$sandbox_root/tmp"
for device in null zero random urandom; do
  touch "$sandbox_root/dev/$device"
  mount --bind "/dev/$device" "$sandbox_root/dev/$device"
done
ln -s /proc/self/fd "$sandbox_root/dev/fd"
mkdir -p "$sandbox_root$task_temp"
# Plain bind intentionally excludes nested mounts, including fs-root itself.
mount --bind "$task_temp" "$sandbox_root$task_temp"
cd "$sandbox_root"
# After chroot, retain only port-binding capability in THIS user/network
# namespace. No host capabilities, mount authority or host filesystem access.
exec chroot "$sandbox_root" /bin/bash -c '
  cd "$1"
  exec /usr/bin/setpriv --bounding-set=-all,+net_bind_service --inh-caps=+net_bind_service --ambient-caps=+net_bind_service "$2" "$1/scripts/local-ci.mjs" --isolated-worker --catalogue-acceptance
' sandbox "$source_root" "$node_binary"
