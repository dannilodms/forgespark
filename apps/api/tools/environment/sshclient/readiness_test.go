package sshclient_test

import (
	"context"
	"crypto/ed25519"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/ssh"

	"github.com/dannilodms/forgespark/apps/api/tools/environment/sshclient"
	"github.com/dannilodms/forgespark/apps/api/tools/environment/sshclient/sshclienttest"
)

// These tests wait for an SSH server that the test starts in its own
// process, as the server of an environment would answer once cloud-init
// has prepared it.

const (
	cloudInitWait = "cloud-init status --wait"
	preparedCheck = "test -f /var/lib/forgespark/server-prepared"
)

func newSigner(t *testing.T) ssh.Signer {
	t.Helper()
	_, private, err := ed25519.GenerateKey(nil)
	require.NoError(t, err)
	signer, err := ssh.NewSignerFromKey(private)
	require.NoError(t, err)
	return signer
}

// aServer starts a server with its own host key, which lets in the deploy
// user with the deploy key, and gives the target that reaches it.
func aServer(t *testing.T) (*sshclienttest.Server, sshclient.Target) {
	t.Helper()
	hostKey, deployKey := newSigner(t), newSigner(t)
	server := sshclienttest.NewServer(t, hostKey, "deploy", deployKey.PublicKey())
	return server, sshclient.Target{Address: server.Address, HostKey: hostKey.PublicKey(), User: "deploy", Key: deployKey}
}

func lines(commands []sshclienttest.Command) []string {
	result := make([]string, 0, len(commands))
	for _, command := range commands {
		result = append(result, command.Line)
	}
	return result
}

func quickly() sshclient.Readiness {
	return sshclient.Readiness{RetryInterval: 10 * time.Millisecond}
}

func TestAServerIsReadyOnceCloudInitHasFinishedAndTheServerIsPrepared(t *testing.T) {
	t.Parallel()
	server, target := aServer(t)

	err := quickly().Wait(context.Background(), target)

	require.NoError(t, err)
	assert.Equal(t, []string{cloudInitWait, preparedCheck}, lines(server.Commands()))
}

func TestAServerIsReadyWhenCloudInitFinishedWithAWarningAndTheServerIsPrepared(t *testing.T) {
	t.Parallel()
	server, target := aServer(t)
	server.Answer(cloudInitWait, 2)

	err := quickly().Wait(context.Background(), target)

	require.NoError(t, err)
}

func TestTheWaitTriesAgainUntilTheServerLetsTheDeployUserIn(t *testing.T) {
	t.Parallel()
	server, target := aServer(t)
	server.RefuseLogins(3)

	err := quickly().Wait(context.Background(), target)

	require.NoError(t, err)
	assert.Equal(t, []string{cloudInitWait, preparedCheck}, lines(server.Commands()))
}

func TestAServerWithAnotherHostKeyIsRefusedBeforeTheDeployKeyIsOffered(t *testing.T) {
	t.Parallel()
	server, target := aServer(t)
	target.HostKey = newSigner(t).PublicKey()
	// The wait is ended while it tries a second time, so that the first
	// attempt, however long it took, has given its reason. The timeout only
	// keeps a broken wait from running forever.
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	go func() {
		server.WaitForClients(2)
		cancel()
	}()

	err := quickly().Wait(ctx, target)

	require.ErrorIs(t, err, sshclient.ErrOtherHostKey)
	assert.Contains(t, err.Error(), "was not ready in time")
	assert.Zero(t, server.Offered(), "the deploy key is never offered to a server that answers with another host key")
	assert.Empty(t, server.Commands())
}

// reachedDeadline is a context whose deadline the test moves to the present
// while the context is not done yet: the moment in which a connection has
// already timed out on the deadline and the context has not reported its end.
type reachedDeadline struct {
	context.Context

	mu       sync.Mutex
	deadline time.Time
}

func (c *reachedDeadline) Deadline() (time.Time, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.deadline, true
}

func (c *reachedDeadline) reach() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.deadline = time.Now()
}

func TestAConnectionThatTimesOutOnTheDeadlineDoesNotReplaceTheReason(t *testing.T) {
	t.Parallel()
	server, target := aServer(t)
	target.HostKey = newSigner(t).PublicKey()
	done, cancel := context.WithCancel(context.Background())
	defer cancel()
	ctx := &reachedDeadline{Context: done, deadline: time.Now().Add(time.Minute)}
	go func() {
		// The first attempt has given its reason. From here every attempt
		// times out as it connects, and the context ends only later.
		server.WaitForClients(2)
		ctx.reach()
		time.Sleep(200 * time.Millisecond)
		cancel()
	}()

	err := quickly().Wait(ctx, target)

	require.ErrorIs(t, err, sshclient.ErrOtherHostKey)
	assert.Contains(t, err.Error(), "was not ready in time")
}

func TestAFailedCloudInitEndsTheWaitAtOnce(t *testing.T) {
	t.Parallel()
	server, target := aServer(t)
	server.Answer(cloudInitWait, 1)

	err := quickly().Wait(context.Background(), target)

	require.EqualError(t, err, "cloud-init failed on the server, with status 1: `cloud-init status --long` there tells why")
	assert.Equal(t, []string{cloudInitWait}, lines(server.Commands()))
}

func TestACloudInitFileThatDidNotRunToItsEndEndsTheWaitAtOnce(t *testing.T) {
	t.Parallel()
	server, target := aServer(t)
	server.Answer(preparedCheck, 1)

	err := quickly().Wait(context.Background(), target)

	require.ErrorContains(t, err, "the cloud-init file did not run to its end")
}

func TestAServerThatNeverAnswersIsGivenUpAtTheEndOfTheContext(t *testing.T) {
	t.Parallel()
	_, target := aServer(t)
	target.Address = "127.0.0.1:1"
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()

	err := quickly().Wait(ctx, target)

	require.ErrorContains(t, err, "the server at 127.0.0.1:1 was not ready in time")
}
