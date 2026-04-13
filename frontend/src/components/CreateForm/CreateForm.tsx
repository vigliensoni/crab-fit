'use client'

import { useState } from 'react'
import { SubmitHandler, useForm } from 'react-hook-form'
import { useRouter } from 'next/navigation'
import { range } from '@giraugh/tools'
import { Temporal } from '@js-temporal/polyfill'

import AvailabilityEditor from '/src/components/AvailabilityEditor/AvailabilityEditor'
import Button from '/src/components/Button/Button'
import CalendarField from '/src/components/CalendarField/CalendarField'
import Content from '/src/components/Content/Content'
import { default as ErrorAlert } from '/src/components/Error/Error'
import SelectField from '/src/components/SelectField/SelectField'
import TextField from '/src/components/TextField/TextField'
import TimeRangeField from '/src/components/TimeRangeField/TimeRangeField'
import { createEvent, EventResponse } from '/src/config/api'
import { useTranslation } from '/src/i18n/client'
import timezones from '/src/res/timezones.json'
import useRecentsStore from '/src/stores/recentsStore'
import { calculateTable, expandTimes } from '/src/utils'

import EventInfo from './components/EventInfo/EventInfo'
import styles from './CreateForm.module.scss'

interface Fields {
  name: string
  /** As `YYYY-MM-DD` or `d` */
  dates: string[]
  time: {
    start: number
    end: number
  }
  timezone: string
}

const defaultValues: Fields = {
  name: '',
  dates: [],
  time: { start: 9, end: 17 },
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
}

const computeTimes = (values: Fields): string[] => {
  const { dates, time, timezone } = values
  const isSpecificDates = dates[0].length !== 1

  return dates.flatMap(dateStr => {
    const date = isSpecificDates
      ? Temporal.PlainDate.from(dateStr)
      : Temporal.Now.plainDateISO().add({ days: Number(dateStr) - Temporal.Now.plainDateISO().dayOfWeek })

    const hours = time.start > time.end ? [...range(0, time.end - 1), ...range(time.start, 23)] : range(time.start, time.end - 1)

    return hours.map(hour => {
      const dateTime = date.toZonedDateTime({ timeZone: timezone, plainTime: Temporal.PlainTime.from({ hour }) }).withTimeZone('UTC')
      if (isSpecificDates) {
        return `${dateTime.hour.toString().padStart(2, '0')}${dateTime.minute.toString().padStart(2, '0')}-${dateTime.day.toString().padStart(2, '0')}${dateTime.month.toString().padStart(2, '0')}${dateTime.year.toString().padStart(4, '0')}`
      } else {
        return `${dateTime.hour.toString().padStart(2, '0')}${dateTime.minute.toString().padStart(2, '0')}-${String(dateTime.dayOfWeek === 7 ? 0 : dateTime.dayOfWeek)}`
      }
    })
  })
}

const CreateForm = ({ noRedirect }: { noRedirect?: boolean }) => {
  const { t, i18n } = useTranslation('home')
  const { push } = useRouter()

  const addRecent = useRecentsStore(state => state.addRecent)

  const {
    register,
    handleSubmit,
    control,
  } = useForm({ defaultValues })

  const [isLoading, setIsLoading] = useState(false)
  const [createdEvent, setCreatedEvent] = useState<EventResponse>()
  const [error, setError] = useState<React.ReactNode>()

  // Step 2: creator availability selection
  const [step, setStep] = useState<1 | 2>(1)
  const [pendingValues, setPendingValues] = useState<Fields>()
  const [allTimes, setAllTimes] = useState<string[]>([])
  const [creatorAvailability, setCreatorAvailability] = useState<string[]>([])
  const [table, setTable] = useState<ReturnType<typeof calculateTable>>()

  const onSubmit: SubmitHandler<Fields> = values => {
    setError(undefined)

    const { name, dates, time } = values

    if (dates.length === 0) {
      return setError(t('form.errors.no_dates'))
    }
    if (time.start === time.end) {
      return setError(t('form.errors.same_times'))
    }

    const times = computeTimes(values)

    if (times.length === 0) {
      return setError(t('form.errors.no_time'))
    }

    // Move to step 2: let creator select their specific availability
    const expanded = expandTimes(times)
    setPendingValues(values)
    setAllTimes(expanded)
    setCreatorAvailability(expanded)
    setTable(calculateTable({ times: expanded, locale: i18n.language, timeFormat: '12h', timezone: values.timezone }))
    setStep(2)
  }

  const onCreate = async () => {
    if (!pendingValues) return
    setIsLoading(true)
    setError(undefined)

    try {
      if (creatorAvailability.length === 0) {
        return setError(t('form.errors.no_time'))
      }

      const { name, timezone } = pendingValues
      const newEvent = await createEvent({ name, times: creatorAvailability, timezone }).catch(e => {
        console.error(e)
        throw new Error('Failed to create event')
      })

      if (noRedirect) {
        setCreatedEvent(newEvent)
        addRecent({
          id: newEvent.id,
          name: newEvent.name,
          created_at: newEvent.created_at,
        })
      } else {
        push(`/${newEvent.id}`)
      }
    } catch (e) {
      setError(t('form.errors.unknown'))
      console.error(e)
    } finally {
      setIsLoading(false)
    }
  }

  if (createdEvent) return <EventInfo event={createdEvent} />

  if (step === 2 && pendingValues) return <>
    <Content>
      <p>{t('form.availability.sublabel')}</p>
    </Content>
    <AvailabilityEditor
      times={allTimes}
      timezone={pendingValues.timezone}
      value={creatorAvailability}
      onChange={setCreatorAvailability}
      table={table}
    />
    <ErrorAlert onClose={() => setError(undefined)}>{error}</ErrorAlert>
    <div className={styles.buttonWrapper}>
      <Button type="button" onClick={() => setStep(1)}>{t('form.availability.back')}</Button>
      <Button
        type="button"
        isLoading={isLoading}
        disabled={isLoading}
        style={noRedirect ? { width: '100%' } : undefined}
        onClick={onCreate}
      >{t('form.button')}</Button>
    </div>
  </>

  return <form
    style={{ marginBlockEnd: noRedirect ? 30 : 60 }}
    onSubmit={handleSubmit(onSubmit)}
    id="create"
  >
    <TextField
      label={t('form.name.label')}
      description={t('form.name.sublabel')}
      type="text"
      {...register('name')}
    />

    <CalendarField
      label={t('form.dates.label')}
      description={t('form.dates.sublabel')}
      control={control}
      name="dates"
    />

    <TimeRangeField
      label={t('form.times.label')}
      description={t('form.times.sublabel')}
      control={control}
      name="time"
    />

    <SelectField
      label={t('form.timezone.label')}
      options={timezones}
      required
      {...register('timezone')}
      defaultOption={t('form.timezone.defaultOption')}
    />

    <ErrorAlert onClose={() => setError(undefined)}>{error}</ErrorAlert>

    <div className={styles.buttonWrapper}>
      <Button
        type="submit"
        isLoading={isLoading}
        disabled={isLoading}
        style={noRedirect ? { width: '100%' } : undefined}
      >{t('form.availability.next')}</Button>
    </div>
  </form>
}

export default CreateForm
