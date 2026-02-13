{{- define "platform.fullname" -}}
platform
{{- end }}

{{- define "platform.labels" -}}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/part-of: store-platform
{{- end }}

{{- define "platform.dbPassword" -}}
{{- if .Values.postgresql.password }}
{{- .Values.postgresql.password }}
{{- else }}
{{- randAlphaNum 24 }}
{{- end }}
{{- end }}
