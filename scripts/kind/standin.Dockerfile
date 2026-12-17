# A stand-in for a kit's engine, with no GPU and no model: the Kubernetes test (scripts/kind/kit-k8s-test.sh) runs the
# manifest `rightnow kit manifest` prints against it. Busybox by digest, so the image is the same on every run.
FROM busybox:1.37.0@sha256:5b0da975d434fb4475a57a353c505122dffbe8b066b7414a3a4391e20bc41028
COPY scripts/kind/standin-serve.sh /standin/serve.sh
